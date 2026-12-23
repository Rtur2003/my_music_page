import {
  AgXToneMapping, BackSide, BoxGeometry, BufferAttribute, CanvasTexture, CircleGeometry, Color,
  DirectionalLight, FrontSide, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createUnpacker } from './unpack';

// Shaders depend on where they draw to: the screen (null), a mirror, a light map.
function compileFor(renderer, target, scene, camera) {
  renderer.setRenderTarget(target);
  const done = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  return done;
}

// The light-map generator compiles its shaders at first use, which would freeze the page
// for up to half a second. A dry run collects them, so the browser can compile them in the
// background. This reaches into three.js; if its insides change, only the freeze returns
// (tests/stage.test.js notices).
async function warmUp(renderer, generator, room) {
  const passes = generator._cubeMapGenerator;
  if (!passes?.render) return;
  const camera = new PerspectiveCamera();
  const shape = new BoxGeometry();
  const sheet = new Group();
  const target = generator._allocateTarget?.() ?? null;
  await compileFor(renderer, target, room, camera);
  const seen = new Set();
  passes.render = (_target, _lod, material) => seen.add(material);
  const draft = generator.fromScene(room, 0.012);
  delete passes.render;
  for (const material of seen) sheet.add(new Mesh(shape, material));
  await compileFor(renderer, draft, sheet, camera);
  draft.dispose();
  target?.dispose();
  shape.dispose();
}

// Softboxes around the subject: [x, y, z], [width, height], brightness.
// They exist only as reflections; there is no HDR file to download.
async function studioLight(renderer, boxes) {
  const room = new Scene();
  const shell = new Mesh(new BoxGeometry(40, 40, 40), new MeshBasicMaterial({ color: '#1d1d20', side: BackSide }));
  room.add(shell);
  for (const [at, [width, height], power, tint = '#ffffff'] of boxes) {
    // Brightest in the middle, like cloth in front of a lamp: no hard edges in the lacquer.
    const sheet = new PlaneGeometry(width, height, 12, 12);
    const spots = sheet.attributes.uv.array;
    const shades = new Float32Array(sheet.attributes.position.count * 3);
    for (let i = 0; i < shades.length / 3; i++) {
      const [u, v] = [spots[i * 2] * 2 - 1, spots[i * 2 + 1] * 2 - 1];
      shades.fill(0.05 + 0.95 * ((1 - u * u) * (1 - v * v)) ** 0.7, i * 3, i * 3 + 3);
    }
    sheet.setAttribute('color', new BufferAttribute(shades, 3));
    const box = new Mesh(sheet, new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(power * 1.6), vertexColors: true }));
    box.position.set(...at);
    box.lookAt(0, 0, 0);
    room.add(box);
  }
  const generator = new PMREMGenerator(renderer);
  await warmUp(renderer, generator, room);
  const target = generator.fromScene(room, 0.012);
  generator.dispose();
  room.traverse((node) => {
    node.geometry?.dispose();
    node.material?.dispose();
  });
  return target.texture;
}

// three.js reads a material's own reflection strength only when it holds the map itself.
export const reflect = (scene, material, envMapIntensity) => Object.assign(material, {
  envMap: scene.environment,
  envMapIntensity,
  envMapRotation: scene.environmentRotation,
});

export async function loadModel(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`model ${response.status}`);
  let data = await response.arrayBuffer();
  // Some servers unpack .gz on the way; only unpack what still is gzip.
  const [a, b] = new Uint8Array(data, 0, 2);
  if (a === 0x1f && b === 0x8b) {
    data = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  const unpacker = createUnpacker();
  try {
    return (await new GLTFLoader().setMeshoptDecoder(unpacker).parseAsync(data, '')).scene;
  } finally {
    unpacker.close();
  }
}

// A canvas that renders only when something changed. `update(dt)` returns true while
// it needs another frame; anything else that changes the picture calls `invalidate()`.
// `onSight(seen)` tells when the canvas comes into view and when it leaves.
export async function createStage(canvas, { fov = 30, softboxes, key, exposure = 1, update, onSight, onLost }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  const lost = (event) => {
    event.preventDefault();
    onLost?.();
  };
  canvas.addEventListener('webglcontextlost', lost);
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = exposure;
  renderer.localClippingEnabled = true;
  // Asking for the log makes the page wait for the graphics driver.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.environment = await studioLight(renderer, softboxes);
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

  const full = Math.min(window.devicePixelRatio || 1, 2);
  let ratio = full;
  let frame = 0;
  let last = 0;
  let visible = true;
  let slow = 0;
  let steady = 0; // frames in a row that came in time
  let retries = 2;
  let pace = 16; // running average of the time between frames
  let before = null; // the sharpness and pace that the last step down gave up
  let capped = false;
  let disposed = false;
  let open = false;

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
    if (elapsed < 200) pace += (elapsed - pace) * 0.08;
    if (slow > 45 && ratio > 0.8 && !capped) {
      // A step that bought no speed means the browser itself holds the frame rate back.
      capped = before !== null && pace > before.pace * 0.92;
      const next = capped ? before.ratio : Math.max(0.75, ratio - 0.25);
      before = { ratio, pace };
      ratio = next;
      slow = 0;
      size();
    }
    // A computer that was busy for a while gets its sharpness back.
    steady = elapsed < 20 ? steady + 1 : 0;
    if (steady > 240 && ratio < full && retries > 0) {
      ratio = Math.min(ratio + 0.25, full);
      before = null;
      capped = false;
      retries--;
      steady = 0;
      size();
    }
    const more = update(Math.min(elapsed / 1000, 0.05));
    renderer.render(scene, camera);
    if (more) invalidate();
    else last = 0;
  };
  const invalidate = () => {
    if (!frame && open && visible && !disposed) frame = requestAnimationFrame(tick);
  };

  const resizer = new ResizeObserver(() => {
    size();
    invalidate();
  });
  resizer.observe(canvas);
  const sight = () => {
    last = 0;
    onSight?.(visible && !document.hidden);
    if (visible) invalidate();
  };
  const watcher = new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
    sight();
  }, { rootMargin: '10%' });
  watcher.observe(canvas);
  document.addEventListener('visibilitychange', sight);
  size();

  // Frees what a part of the scene holds on the graphics card. The light map is shared.
  function discard(root) {
    root.traverse((node) => {
      node.geometry?.dispose();
      for (const material of [node.material].flat()) {
        if (!material) continue;
        for (const value of Object.values(material)) if (value?.isTexture && value !== scene.environment) value.dispose();
        material.dispose();
      }
    });
  }

  return {
    renderer, scene, camera, sun, invalidate,
    // Call once the scene is complete, and again when more has been added to it. Nothing is
    // drawn before its shaders are compiled: that would make the page wait for them.
    async ready(targets = []) {
      await Promise.all([null, ...targets].map((target) => compileFor(renderer, target, scene, camera)));
      // First use of a program still costs a few milliseconds: take them one at a time.
      for (const program of [...renderer.info.programs]) {
        program.getUniforms();
        await new Promise((resolve) => { setTimeout(resolve); });
        if (disposed) return;
      }
      open = true;
      invalidate();
    },
    discard,
    // Draws a hidden part once, one pixel of it: its shadows, pictures and shapes are then on the
    // graphics card before anybody sees it come into view.
    rehearse(part) {
      if (disposed || !open) return;
      part.visible = true;
      renderer.shadowMap.needsUpdate = true;
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
      part.visible = false;
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    },
    refreshShadows: () => { renderer.shadowMap.needsUpdate = true; },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      resizer.disconnect();
      watcher.disconnect();
      document.removeEventListener('visibilitychange', sight);
      canvas.removeEventListener('webglcontextlost', lost);
      discard(scene);
      scene.environment.dispose();
      renderer.dispose();
    },
  };
}

// A pool of light on a dark floor, with the soft dark patch an object leaves under itself.
// `draw(ctx)` fills the footprint, in scene units around the circle's centre; `contact`
// is the blur of the darkest line, right where the object touches the floor.
export function lightPool({ radius, color, at, softness, contact, draw }) {
  const size = 512;
  const paint = (background, work) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);
    work(ctx);
    return new CanvasTexture(canvas);
  };
  const alphaMap = paint('#000', (ctx) => {
    const pool = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size / 2);
    [[0, 255], [0.35, 190], [0.6, 96], [0.82, 28], [1, 0]].forEach(([stop, level]) => pool.addColorStop(stop, `rgb(${level} ${level} ${level})`));
    ctx.fillStyle = pool;
    ctx.fillRect(0, 0, size, size);
  });
  const map = paint('#fff', (ctx) => {
    ctx.translate(size / 2, size / 2);
    ctx.scale(size / 2 / radius, size / 2 / radius);
    ctx.fillStyle = 'rgb(0 0 0 / .62)';
    for (const [blur, alpha] of [[softness, 1], [softness / 3, 0.75], ...(contact ? [[contact, 1], [contact, 1]] : [])]) {
      ctx.filter = `blur(${blur}px)`;
      ctx.globalAlpha = alpha;
      draw(ctx);
    }
  });
  const mesh = new Mesh(
    new CircleGeometry(radius, 72),
    new MeshStandardMaterial({ color, map, aoMap: map, alphaMap, roughness: 0.92, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(...at);
  mesh.receiveShadow = true;
  return mesh;
}

// Mesh and material lookups by the names given in Blender.
export function catalogue(root) {
  const nodes = {};
  const materials = {};
  root.traverse((node) => {
    nodes[node.name] ??= node;
    if (node.isMesh) {
      materials[node.material.name] ??= node.material;
      node.material.side = FrontSide; // Blender marks closed solids as double-sided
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
