import {
  AgXToneMapping, BackSide, BoxGeometry, BufferAttribute, Color, DirectionalLight, Mesh, MeshBasicMaterial, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
// The plain JavaScript decoder: the usual one is WebAssembly, which the page's CSP blocks.
import { MeshoptDecoder } from '../../node_modules/meshoptimizer/meshopt_decoder_reference.js';

// Softboxes around the subject: [x, y, z], [width, height], brightness.
// They exist only as reflections; there is no HDR file to download.
function studioLight(renderer, boxes) {
  const room = new Scene();
  const shell = new Mesh(new BoxGeometry(40, 40, 40), new MeshBasicMaterial({ color: '#1d1d20', side: BackSide }));
  room.add(shell);
  for (const [at, [width, height], power, tint = '#ffffff'] of boxes) {
    const box = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(power) }));
    box.position.set(...at);
    box.lookAt(0, 0, 0);
    room.add(box);
  }
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.012);
  generator.dispose();
  room.traverse((node) => {
    node.geometry?.dispose();
    node.material?.dispose();
  });
  return target.texture;
}

export async function loadModel(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`model ${response.status}`);
  let data = await response.arrayBuffer();
  // Some servers unpack .gz on the way; only unpack what still is gzip.
  const [a, b] = new Uint8Array(data, 0, 2);
  if (a === 0x1f && b === 0x8b) {
    data = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '');
  return scene;
}

// A canvas that renders only when something changed. `update(dt)` returns true while
// it needs another frame; anything else that changes the picture calls `invalidate()`.
export function createStage(canvas, { fov = 30, softboxes, key, exposure = 1, update, onLost }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.environment = studioLight(renderer, softboxes);
  const camera = new PerspectiveCamera(fov, 1, 0.05, 80);

  const sun = new DirectionalLight('#ffffff', key.power);
  sun.position.set(...key.at);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.012;
  Object.assign(sun.shadow.camera, { left: -key.reach, right: key.reach, top: key.reach, bottom: -key.reach, near: 0.5, far: 40 });
  scene.add(sun, sun.target);

  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  let frame = 0;
  let last = 0;
  let visible = true;
  let slow = 0;
  let disposed = false;

  const size = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const tick = (now) => {
    frame = 0;
    const elapsed = last ? now - last : 16;
    last = now;
    // Three seconds' worth of slow frames costs a step of sharpness, never the animation.
    slow = elapsed > 26 && elapsed < 200 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 45 && ratio > 0.8) {
      ratio = Math.max(0.75, ratio - 0.25);
      slow = 0;
      size();
    }
    const more = update(Math.min(elapsed / 1000, 0.05));
    renderer.render(scene, camera);
    if (more) invalidate();
    else last = 0;
  };
  const invalidate = () => {
    if (!frame && visible && !disposed) frame = requestAnimationFrame(tick);
  };

  const resizer = new ResizeObserver(() => {
    size();
    invalidate();
  });
  resizer.observe(canvas);
  const watcher = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
    if (visible) invalidate();
  }, { rootMargin: '10%' });
  watcher.observe(canvas);
  const lost = (event) => {
    event.preventDefault();
    onLost?.();
  };
  canvas.addEventListener('webglcontextlost', lost);
  size();

  return {
    renderer, scene, camera, sun, invalidate,
    refreshShadows: () => { renderer.shadowMap.needsUpdate = true; },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      resizer.disconnect();
      watcher.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      scene.traverse((node) => {
        node.geometry?.dispose();
        for (const material of [node.material].flat()) {
          if (!material) continue;
          for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
          material.dispose();
        }
      });
      scene.environment.dispose();
      renderer.dispose();
    },
  };
}

// Mesh and material lookups by the names given in Blender.
export function catalogue(root) {
  const nodes = {};
  const materials = {};
  root.traverse((node) => {
    nodes[node.name] ??= node;
    if (node.isMesh) {
      materials[node.material.name] ??= node.material;
      node.castShadow = true;
      node.receiveShadow = true;
      if (node.isInstancedMesh) node.frustumCulled = false;
    }
  });
  return { nodes, materials };
}

// Applies a baked top-down occlusion map to the static meshes that use these materials.
// `box` is the area the map covers, in scene units.
export function shade(root, texture, box, names) {
  if (!texture) return;
  root.updateMatrixWorld(true);
  const at = new Vector3();
  root.traverse((node) => {
    if (!node.isMesh || node.isInstancedMesh || node.parent !== root.children[0] || !names.includes(node.material.name)) return;
    const { position } = node.geometry.attributes;
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
      uv[i * 2] = (at.x - box.left) / (box.right - box.left);
      uv[i * 2 + 1] = (at.z - box.far) / (box.near - box.far);
    }
    node.geometry.setAttribute('uv1', new BufferAttribute(uv, 2));
    node.material = node.material.clone();
    node.material.aoMap = texture;
    node.material.aoMapIntensity = 1;
  });
}

export const smooth = (from, to, value) => {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};
