// Turns the raw Blender exports (models/build/*.glb) into what the page loads
// (src/three/models/*.glb.gz). Parts that never move are merged by material, repeated
// parts become GPU instances, and the result is quantized, meshopt-packed and gzipped.
//
//   blender -b -P models/turntable.py -- export bake
//   blender -b -P models/piano.py -- export bake
//   blender -b -P models/crate.py -- export
//   node scripts/build-models.js
import { mkdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshGPUInstancing, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { cloneDocument, dedup, joinPrimitives, prune, quantize, reorder, transformPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

// `moving`: nodes the page animates or lights apart; each keeps its own transform and merges its children.
// `templates`: Blender source meshes left at the origin.
const MODELS = {
  turntable: {
    moving: ['platter', 'record', 'arm', 'armPitch', 'startButton', 'lift', 'cueLever', 'faderKnob'],
    templates: ['dot'],
    uvs: ['label'],
  },
  piano: {
    moving: ['keys', 'lid', 'lyre', 'pedal0', 'pedal1', 'pedal2'],
    templates: ['string', 'woundString', 'tuningPin', 'agraffe', 'hitchPin', 'damper', 'damperFelt', 'bead'],
    uvs: [],
  },
  crate: { moving: [], templates: [], uvs: [] },
};
const INSTANCE_FROM = 6;
const KEY = /^key\.\d\d$/;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
await mkdir('src/three/models', { recursive: true });

const multiply = (a, b) => {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
};
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// Every mesh under `root` with its matrix relative to it, stopping at other moving nodes.
function collect(root, stops, matrix = IDENTITY, found = []) {
  if (root.getMesh()) found.push({ mesh: root.getMesh(), matrix });
  for (const child of root.listChildren()) {
    if (!stops.has(child.getName())) collect(child, stops, multiply(matrix, child.getMatrix()), found);
  }
  return found;
}

function pack(name, { moving, templates, uvs }) {
  return async (doc) => {
    const scene = doc.getRoot().listScenes()[0];
    const buffer = doc.getRoot().listBuffers()[0];
    const instancing = doc.createExtension(EXTMeshGPUInstancing).setRequired(true);
    const stops = new Set(moving);
    const nodes = new Map(doc.getRoot().listNodes().map((node) => [node.getName(), node]));
    for (const template of templates) nodes.get(template)?.dispose();
    for (const prim of doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
      for (const semantic of prim.listSemantics()) {
        const keep = semantic === 'POSITION' || semantic === 'NORMAL' || (semantic === 'TEXCOORD_0' && uvs.includes(prim.getMaterial()?.getName()));
        if (!keep) prim.setAttribute(semantic, null);
      }
    }

    const roots = [scene.listChildren()[0], ...moving.map((id) => nodes.get(id))];
    if (roots.some((node) => !node)) throw new Error(`${name}: a moving node is missing`);
    const batches = roots.map((root) => ({ root, parts: root.getName() === 'keys' ? [] : collect(root, stops) }));

    for (const { root, parts } of batches) {
      const uses = new Map();
      for (const { mesh, matrix } of parts) uses.set(mesh, [...(uses.get(mesh) ?? []), matrix]);
      const merged = new Map();
      const created = [];
      for (const [mesh, matrices] of uses) {
        if (matrices.length >= INSTANCE_FROM) {
          const node = doc.createNode(mesh.getName());
          const [t, r, s] = [[], [], []];
          for (const matrix of matrices) {
            node.setMatrix(matrix);
            t.push(...node.getTranslation());
            r.push(...node.getRotation());
            s.push(...node.getScale());
          }
          node.setMatrix(IDENTITY).setMesh(mesh);
          const accessor = (type, array) => doc.createAccessor().setType(type).setArray(new Float32Array(array)).setBuffer(buffer);
          node.setExtension('EXT_mesh_gpu_instancing', instancing.createInstancedMesh()
            .setAttribute('TRANSLATION', accessor('VEC3', t))
            .setAttribute('ROTATION', accessor('VEC4', r))
            .setAttribute('SCALE', accessor('VEC3', s)));
          created.push(node);
          continue;
        }
        for (const matrix of matrices) {
          for (const prim of mesh.listPrimitives()) {
            const copy = prim.clone();
            for (const semantic of copy.listSemantics()) copy.setAttribute(semantic, copy.getAttribute(semantic).clone());
            if (copy.getIndices()) copy.setIndices(copy.getIndices().clone());
            transformPrimitive(copy, matrix);
            const id = prim.getMaterial().getName();
            merged.set(id, [...(merged.get(id) ?? []), copy]);
          }
        }
      }
      for (const [id, prims] of merged) {
        const mesh = doc.createMesh(id).addPrimitive(prims.length > 1 ? joinPrimitives(prims) : prims[0]);
        created.push(doc.createNode(`${root.getName()}-${id}`).setMesh(mesh));
      }
      root.packed = created;
    }

    const kept = new Set(roots);
    for (const node of doc.getRoot().listNodes()) {
      if (kept.has(node) || roots.some((root) => root.packed.includes(node)) || KEY.test(node.getName())) continue;
      // A moving node nested in a dropped group climbs to the nearest kept ancestor.
      for (const child of node.listChildren()) {
        if (!kept.has(child)) continue;
        let parent = node;
        let matrix = child.getMatrix();
        while (!kept.has(parent)) {
          matrix = multiply(parent.getMatrix(), matrix);
          parent = parent.getParentNode();
        }
        child.setMatrix(matrix);
        parent.addChild(child);
      }
    }
    for (const root of roots) {
      if (root.getName() !== 'keys') root.setMesh(null);
      for (const child of root.listChildren()) if (!kept.has(child) && !KEY.test(child.getName())) root.removeChild(child);
      for (const node of root.packed) root.addChild(node);
    }
  };
}

for (const [name, options] of Object.entries(MODELS)) {
  const source = await io.read(`models/build/${name}.glb`);
  const doc = cloneDocument(source);
  await doc.transform(
    pack(name, options),
    prune({ keepAttributes: true }),
    dedup(),
    weld(),
    quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, pattern: /^(POSITION|NORMAL|TEXCOORD)/ }),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    prune({ keepAttributes: true }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const glb = await io.writeBinary(doc);
  const packed = gzipSync(glb, { level: 9 });
  await writeFile(`src/three/models/${name}.glb.gz`, packed);
  const draws = doc.getRoot().listNodes().filter((node) => node.getMesh()).length;
  console.log(`${name}: ${(glb.length / 1024).toFixed(0)} KB packed, ${(packed.length / 1024).toFixed(0)} KB gzipped, ${draws} drawn nodes`);
}
