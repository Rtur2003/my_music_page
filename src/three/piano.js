import {
  Box3, BufferAttribute, BufferGeometry, CatmullRomCurve3, InstancedMesh, Matrix4, Plane, Raycaster, Vector2, Vector3,
} from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import * as engine from '../player/engine';
import modelUrl from './models/piano.glb.gz?url';
import shadeUrl from './models/piano-ao.webp?url';
import { shadeTexture } from './artwork';
import { isBlack, keyAt } from './keyboard';
import { grain } from './grain';
import { catalogue, createStage, lightPool, loadModel, reflect, shade, smooth } from './stage';

const SCALE = 0.25; // one unit is 400 mm of piano
const TRAVEL = 0.043; // a pressed key turns 2.5 degrees about its balance point
const LIFTED = 0.1; // dampers rise 4 mm
const OCTAVE = 0.411; // seven white keys, side by side

// The camera's walk: the audience's side, over the strings, down to the keyboard.
const PATHS = {
  wide: {
    fov: [27, 31],
    eye: [[12.1, 5.2, 5.5], [9.7, 7.1, 2.9], [3.5, 6.6, 3.1], [0, 4.75, 2.6]],
    target: [[-2.3, 2.2, -2.2], [0, 2.2, -2.5], [-0.1, 2.1, -1.6], [0, 1.82, -0.5]],
  },
  tall: {
    fov: [40.5, 28],
    eye: [[13.4, 7, 9.2], [9.2, 8, 3.8], [3, 6.6, 3], [0, 4.5, 0.42]],
    target: [[-0.3, 3.95, -2.25], [0, 2.6, -2.4], [0, 2.2, -1.2], [0, 1.72, -0.33]],
  },
};
for (const path of Object.values(PATHS)) {
  for (const name of ['eye', 'target']) {
    path[name] = new CatmullRomCurve3(path[name].map((point) => new Vector3(...point)), false, 'centripetal');
  }
}

// The case, the legs and the lyre as seen from above, for the shade they throw on the floor.
function footprint(ctx) {
  const at = (x, y) => [(x / 100) * SCALE, (-y / 100) * SCALE + 3.2];
  ctx.beginPath();
  ctx.moveTo(...at(-785, 0));
  ctx.lineTo(...at(785, 0));
  ctx.lineTo(...at(785, 720));
  ctx.bezierCurveTo(...at(780, 1250), ...at(260, 1500), ...at(170, 2140));
  ctx.bezierCurveTo(...at(60, 2700), ...at(-240, 2740), ...at(-430, 2740));
  ctx.bezierCurveTo(...at(-700, 2740), ...at(-785, 2500), ...at(-785, 2330));
  ctx.fill();
}

// The open lid mirrors the strings. Its underside becomes a planar mirror, laid over the
// black lacquer and added to it, so the lacquer's own highlights stay.
function lidMirror(lid, size) {
  const source = lid.children.find((child) => child.isMesh && child.material.name === 'lacquer');
  const { position, normal } = source.geometry.attributes;
  const index = source.geometry.index;
  const corner = new Vector3();
  const facing = new Vector3();
  const lowest = [];
  let floorLevel = Infinity;
  for (let i = 0; i < index.count; i += 3) {
    facing.fromBufferAttribute(normal, index.getX(i));
    if (facing.y > -0.98) continue;
    const triangle = [0, 1, 2].map((k) => corner.fromBufferAttribute(position, index.getX(i + k)).applyMatrix4(source.matrix).toArray());
    const level = Math.min(...triangle.map((point) => point[1]));
    floorLevel = Math.min(floorLevel, level);
    lowest.push({ triangle, level });
  }
  // Reflector mirrors about its local +z, so the underside is stored lying in the xy plane.
  const points = lowest.filter(({ level }) => level < floorLevel + 0.02).flatMap(({ triangle }) => triangle.flatMap(([x, , z]) => [x, z, 0]));
  if (!points.length) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.computeBoundingSphere();
  const mirror = new Reflector(geometry, {
    textureWidth: size,
    textureHeight: size,
    clipBias: 0,
    multisample: 4,
    shader: {
      name: 'LacquerMirror',
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUvw;
        void main() {
          vUvw = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        varying vec4 vUvw;
        void main() {
          // Polished by hand, not glass: a few samples side by side take the edge off.
          vec2 at = vUvw.xy / vUvw.w;
          vec4 seen = texture2D(tDiffuse, at) * 0.28;
          for (int i = 0; i < 6; i++) {
            float turn = float(i) * 1.0472 + 0.4;
            seen += texture2D(tDiffuse, at + vec2(cos(turn), sin(turn)) * 0.0021) * 0.12;
          }
          gl_FragColor = vec4(seen.rgb * seen.a * 0.2, 0.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  });
  Object.assign(mirror.material, { transparent: true, depthWrite: false, premultipliedAlpha: true });
  // Local +z must point out of the underside, which faces -y in the lid's own frame.
  mirror.rotation.x = Math.PI / 2;
  mirror.position.y = floorLevel - 0.004;
  mirror.castShadow = mirror.receiveShadow = false;
  // The virtual camera stands above the lid, so the lid itself must step aside.
  const render = mirror.onBeforeRender;
  mirror.onBeforeRender = (...view) => {
    source.visible = false;
    render.apply(mirror, view);
    source.visible = true;
  };
  lid.add(mirror);
  return mirror;
}

export async function createPiano(canvas, { onPress, onRelease, onLost, mirror = 1024 } = {}) {
  const [model, contact] = await Promise.all([loadModel(modelUrl), shadeTexture(shadeUrl)]);
  const { nodes, materials } = catalogue(model);
  const stage = await createStage(canvas, {
    exposure: 1.2,
    onLost,
    update,
    softboxes: [
      [[-6, 12, -8], [15, 2.6], 8.5, '#fff3e2'],
      [[13, 9, 2], [3, 10], 4, '#fff1df'],
      [[2, 15, 5], [14, 3], 2.4],
      [[-13, 6, 8], [3, 9], 2.2, '#e4edff'],
      [[10.1, 4.6, 13.6], [30, 1.6], 2.6], // faces the fallboard once the studio has turned
      [[-9, 6, -15], [16, 1.4], 7, '#e4edff'],
      // Broad and faint, low down: they only draw the curve of the case and the legs.
      [[17, 1.6, -3], [12, 7], 0.42, '#eef2ff'],
      [[10.1, 0.4, 13.6], [22, 4], 0.34],
    ],
    key: { at: [4.5, 11, 4], power: 1.9, reach: 6.4 },
  });
  const { scene, camera, sun } = stage;
  sun.target.position.set(0, 1.6, -3.2);

  scene.add(model, lightPool({ radius: 10, color: '#16171b', at: [0, 0, -3], softness: 14, draw: footprint }));
  reflect(scene, materials.brass, 1);
  reflect(scene, materials.gilt, 1);
  reflect(scene, materials.lacquer, 1);
  // Bronze over cast iron, darker than the wood behind the strings. The loader has made a copy
  // of this material for the beads.
  model.traverse(({ material }) => {
    if (material?.name !== 'plate') return;
    Object.assign(reflect(scene, material, 0.75), { metalness: 1, roughness: 0.42 }).color.set('#8c6730');
  });
  materials.ivory.color.set('#ffffff');
  materials.felt.color.set('#4d0f10');
  Object.assign(materials.spruce, { roughness: 0.6, clearcoat: 0.12 });
  materials.spruce.color.set('#d9b583');
  materials.maple.color.set('#a5672e');
  // The case above keeps the studio's light off the lyre.
  const shaded = Object.assign(reflect(scene, materials.lacquer.clone(), 0.22), { roughness: 0.34, clearcoat: 0.3, clearcoatRoughness: 0.3 });
  nodes.lyre.traverse((node) => {
    if (node.material === materials.lacquer) node.material = shaded;
  });
  // Baked before scaling: the map is laid out in the model's own units.
  shade(model, contact, { left: -7.85, right: 7.85, near: -3.3, far: -27.4 }, ['plate', 'spruce', 'maple']);
  model.scale.setScalar(SCALE);
  model.traverse((node) => {
    if (node.isMesh && ['plate', 'spruce'].includes(node.material.name)) grain(node.material, node.material.name);
  });

  // ---- Keys become one instanced mesh per shape, so 88 of them cost a dozen draws.
  const { keys } = nodes;
  const keyMeshes = [];
  const shapes = new Map();
  for (let key = 0; key < 88; key++) {
    const node = nodes[`key${String(key + 1).padStart(2, '0')}`];
    node.updateMatrix();
    const mesh = node.isMesh ? node : node.children[0];
    const matrix = node.isMesh ? node.matrix.clone() : node.matrix.clone().multiply(mesh.matrix);
    const shape = mesh.geometry.uuid;
    if (!shapes.has(shape)) shapes.set(shape, { geometry: mesh.geometry, material: mesh.material, members: [] });
    shapes.get(shape).members.push({ key, matrix });
  }
  keys.clear();
  for (const { geometry, material, members } of shapes.values()) {
    const mesh = new InstancedMesh(geometry, material, members.length);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    members.forEach(({ key, matrix }, index) => {
      mesh.setMatrixAt(index, matrix);
      keyMeshes[key] = { mesh, index, rest: matrix };
    });
    keys.add(mesh);
  }
  model.updateMatrixWorld(true);
  const reach = new Box3();
  const boxes = keyMeshes.map(({ mesh, rest }) => {
    mesh.geometry.computeBoundingBox();
    reach.copy(mesh.geometry.boundingBox).applyMatrix4(rest).applyMatrix4(keys.matrixWorld);
    return { x0: reach.min.x, x1: reach.max.x, z0: reach.min.z, z1: reach.max.z };
  });
  const whiteTop = reach.max.y;

  // Dampers follow their keys: sorted across the case they run in the same order.
  const dampers = [];
  model.traverse((node) => {
    if (!node.isInstancedMesh || !['damper', 'feltWhite'].includes(node.material.name) || node.count < 60) return;
    const rows = Array.from({ length: node.count }, (_, index) => {
      const rest = new Matrix4();
      node.getMatrixAt(index, rest);
      return { index, rest };
    }).sort((a, b) => a.rest.elements[12] - b.rest.elements[12]);
    dampers.push({ node, rows });
  });

  const mirrored = mirror ? lidMirror(nodes.lid, mirror) : null;

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heard = new Float32Array(88);
  const held = new Map(); // key -> how many fingers hold it
  const depth = new Float32Array(88);
  const turn = new Matrix4();
  const pose = new Matrix4();
  const eye = new Vector3();
  const target = new Vector3();
  let scroll = 0;
  let shown = 0;
  let octave = 0;
  let slid = 0;

  function update(dt) {
    const playing = engine.readKeys(heard);
    let moved = false;
    for (let key = 0; key < 88; key++) {
      const goal = held.get(key) ? 1 : still ? 0 : heard[key] > 0 ? 0.55 + heard[key] * 0.45 : 0;
      const before = depth[key];
      if (before === goal) continue;
      const next = before + (goal - before) * Math.min(1, dt * (goal > before ? 34 : 15));
      depth[key] = Math.abs(next - goal) < 0.004 ? goal : next;
      const { mesh, index, rest } = keyMeshes[key];
      mesh.setMatrixAt(index, pose.multiplyMatrices(turn.makeRotationX(depth[key] * TRAVEL), rest));
      mesh.instanceMatrix.needsUpdate = true;
      for (const { node, rows } of dampers) {
        const row = rows[key];
        if (!row) continue;
        pose.copy(row.rest);
        pose.elements[13] += depth[key] * LIFTED;
        node.setMatrixAt(row.index, pose);
        node.instanceMatrix.needsUpdate = true;
      }
      moved = true;
    }
    if (moved) stage.refreshShadows();

    shown += (scroll - shown) * (still ? 1 : 1 - Math.exp(-dt * 7));
    const wide = camera.aspect > 0.95;
    const path = wide ? PATHS.wide : PATHS.tall;
    const t = smooth(0.04, 0.96, shown);
    path.eye.getPoint(t, eye);
    path.target.getPoint(t, target);
    // Small screens sit closer, on part of the keyboard, and slide along it by octaves.
    const small = !wide || canvas.clientWidth < 1000;
    const seated = smooth(0.8, 1, t);
    slid += (octave - slid) * (still ? 1 : 1 - Math.exp(-dt * 9));
    if (small) {
      eye.x += slid * OCTAVE * seated;
      target.x += slid * OCTAVE * seated;
    }
    const fit = wide ? Math.max(1, 1.6 / camera.aspect) * (small ? 1 - 0.45 * seated : 1) : 1;
    camera.position.copy(eye).sub(target).multiplyScalar(fit).add(target);
    camera.lookAt(target);
    const fov = path.fov[0] + (path.fov[1] - path.fov[0]) * t;
    if (Math.abs(fov - camera.fov) > 0.001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // At the keyboard the studio stands square to the player, so both sides shine alike.
    scene.environmentRotation.y = smooth(0.55, 1, t) * -0.64;
    materials.lacquer.envMapIntensity = 1 - smooth(0.55, 1, t) * 0.55;
    // Seen steeply from above, the name on the fallboard faces away from the lights.
    materials.gilt.envMapIntensity = wide ? 1 : 1 + seated * 5;
    // Seen from the keyboard the lid's underside is out of view: skip its second render.
    if (mirrored) mirrored.visible = t < 0.93;
    return playing || moved || held.size > 0 || Math.abs(scroll - shown) > 0.0004 || Math.abs(octave - slid) > 0.002;
  }

  const strike = (key) => {
    held.set(key, (held.get(key) ?? 0) + 1);
    stage.invalidate();
  };
  const lift = (key) => {
    const count = (held.get(key) ?? 0) - 1;
    if (count > 0) held.set(key, count);
    else held.delete(key);
    stage.invalidate();
  };

  // ---- Fingers. Sliding across the keys plays them one after another.
  const ray = new Raycaster();
  const plane = new Plane(new Vector3(0, 1, 0), -whiteTop);
  const point = new Vector3();
  const pointer = new Vector2();
  const touches = new Map(); // pointerId -> key
  const locate = (event) => {
    const box = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(pointer, camera);
    // From behind the fallboard the keys cannot be reached.
    if (ray.ray.direction.z > 0 || !ray.ray.intersectPlane(plane, point)) return null;
    const key = keyAt(boxes, point.x, point.z);
    if (key === null) return null;
    const { z0, z1 } = boxes[key];
    // Further out on the key means more leverage, and a louder note.
    return { key, velocity: 0.45 + 0.45 * ((point.z - z0) / (z1 - z0)) };
  };
  const down = (event) => {
    if (event.button !== 0) return;
    const hit = locate(event);
    if (!hit) return;
    canvas.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, hit.key);
    onPress?.(hit.key, hit.velocity);
  };
  const move = (event) => {
    const hit = locate(event);
    if (!touches.has(event.pointerId)) {
      canvas.style.cursor = hit ? 'pointer' : '';
      return;
    }
    const from = touches.get(event.pointerId);
    if (hit?.key === from) return;
    if (from !== null) onRelease?.(from);
    touches.set(event.pointerId, hit?.key ?? null);
    if (hit) onPress?.(hit.key, hit.velocity * 0.85);
  };
  const up = (event) => {
    if (!touches.has(event.pointerId)) return;
    const key = touches.get(event.pointerId);
    touches.delete(event.pointerId);
    if (key !== null) onRelease?.(key);
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  const unsubscribe = engine.subscribe(stage.invalidate);
  stage.refreshShadows();

  return {
    strike,
    lift,
    scrollTo(progress) {
      scroll = progress;
      stage.invalidate();
    },
    slideTo(next) {
      octave = next;
      stage.invalidate();
    },
    ready: () => stage.ready(mirrored ? [mirrored.getRenderTarget()] : []),
    // Where a key is on screen, in CSS pixels: used to check the hit areas.
    locateKey(key) {
      const { x0, x1, z0, z1 } = boxes[key];
      point.set((x0 + x1) / 2, whiteTop, z0 + (z1 - z0) * (isBlack(key) ? 0.5 : 0.85)).project(camera);
      return [((point.x + 1) / 2) * canvas.clientWidth, ((1 - point.y) / 2) * canvas.clientHeight];
    },
    stage,
    dispose() {
      unsubscribe();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      mirrored?.dispose();
      stage.dispose();
    },
  };
}
