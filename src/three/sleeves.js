import {
  BufferAttribute, BufferGeometry, DataArrayTexture, InstancedBufferAttribute, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, MeshDepthMaterial, MeshStandardMaterial, Plane, RGBAFormat, RGBADepthPacking, SRGBColorSpace,
  UnsignedByteType, Vector2, Vector3,
} from 'three';
import { picture } from './artwork';

const SIDE = 3.15; // 1 unit = 100 mm
const ROWS = 12; // enough for the card to bend
const COVER = 256;
const RIM = [[0.5, 0, 0], [0.42, 0.6, 0.5], [0.2, 0.95, 0.86], [0, 1, 1], [-0.2, 0.95, 0.86], [-0.42, 0.6, 0.5], [-0.5, 0, 0]];
const ROUND = 0.011;

// One printed sleeve, 1 unit thick, standing on its lower edge. `part` says what a vertex
// belongs to: x = 0 front, 1 back, 2 printed rim, 3 the open side; y runs across the thickness.
function sleeveGeometry() {
  const [position, normal, uv, part, index] = [[], [], [], [], []];
  const half = SIDE / 2;
  const put = (x, y, z, nx, ny, nz, u, v, kind) => {
    position.push(x, y, z);
    normal.push(nx, ny, nz);
    uv.push(u, v);
    part.push(kind, z);
    return position.length / 3 - 1;
  };
  for (const [z, kind] of [[0.5, 0], [-0.5, 1]]) {
    const rows = [];
    for (let row = 0; row <= ROWS; row++) {
      const v = row / ROWS;
      rows.push([-1, 1].map((side) => put(side * half, v * SIDE, z, 0, 0, z * 2, side / 2 + 0.5, v, kind)));
    }
    for (let row = 0; row < ROWS; row++) {
      const [[a, b], [c, d]] = [rows[row], rows[row + 1]];
      if (z > 0) index.push(a, b, d, a, d, c);
      else index.push(a, d, b, a, c, d);
    }
  }
  // Four rounded rims, following the edge of the front from corner to corner.
  const steps = Array.from({ length: ROWS + 1 }, (_, row) => row / ROWS);
  const sides = [
    [steps.map((v) => [1, v]), [1, 0], 3],
    [[[1, 1], [0, 1]], [0, 1], 2],
    [steps.toReversed().map((v) => [0, v]), [-1, 0], 2],
    [[[0, 0], [1, 0]], [0, -1], 2],
  ];
  for (const [path, out, kind] of sides) {
    const rings = path.map(([u, v]) => RIM.map(([z, bulge, face]) => {
      const corner = (value) => (value === 0 ? -1 : value === 1 ? 1 : 0);
      const x = (u - 0.5) * SIDE + (out[0] || corner(u)) * bulge * ROUND;
      const y = v * SIDE + (out[1] || corner(v)) * bulge * ROUND;
      const flat = Math.sqrt(1 - face * face) * Math.sign(z);
      return put(x, y, z, out[0] * face, out[1] * face, flat, u, v, kind);
    }));
    for (let i = 1; i < rings.length; i++) {
      for (let k = 1; k < RIM.length; k++) {
        const [a, b, c, d] = [rings[i - 1][k - 1], rings[i - 1][k], rings[i][k - 1], rings[i][k]];
        index.push(a, b, d, a, d, c);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(part), 2));
  geometry.setIndex(index);
  return geometry;
}

// `body` = thickness and bow, `air` = the gap to the sleeve in front at the foot and at the
// top, and how far the sleeve has been drawn out (ALONE: it stands by itself). All in scene units.
export const ALONE = 4;
const VERTEX_PARS = /* glsl */ `
attribute vec2 part;
attribute vec2 body;
attribute vec3 air;
attribute vec2 layer;
varying vec2 vPart;
varying vec2 vCover;
varying vec3 vAir;
varying float vHeight;
varying float vThick;
flat varying float vLayer;
flat varying float vWear;
`;
const BEND = /* glsl */ `
transformed.z = transformed.z * body.x + body.y * 4.0 * uv.y * (1.0 - uv.y);
`;
const VERTEX = /* glsl */ `
vPart = part;
vCover = uv;
vAir = air;
vHeight = position.y + air.z;
vThick = body.x;
vLayer = layer.x;
vWear = layer.y;
`;
const FRAGMENT_PARS = /* glsl */ `
varying vec2 vPart;
varying vec2 vCover;
varying vec3 vAir;
varying float vHeight;
varying float vThick;
flat varying float vLayer;
flat varying float vWear;
uniform sampler2DArray uCovers;
uniform sampler2D uFirst;
uniform sampler2D uSecond;
uniform vec2 uSharp;
uniform vec2 uSharpness;
float cardHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cardNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cardHash(i), cardHash(i + vec2(1.0, 0.0)), f.x), mix(cardHash(i + vec2(0.0, 1.0)), cardHash(i + 1.0), f.x), f.y);
}
float cardShade = 1.0;
`;
const COLOUR = /* glsl */ `
{
  vec2 at = vec2(vCover.x, 1.0 - vCover.y);
  vec3 art = texture(uCovers, vec3(at, vLayer)).rgb;
  if (abs(vLayer - uSharp.x) < 0.5) art = mix(art, texture2D(uFirst, at).rgb, uSharpness.x);
  if (abs(vLayer - uSharp.y) < 0.5) art = mix(art, texture2D(uSecond, at).rgb, uSharpness.y);
  float along = mix(vCover.x, vCover.y, step(2.5, vPart.x));
  // Light reaches down between two sleeves about as far as they stand apart.
  float deep = max(3.12 - vHeight, 0.0);
  float gap = mix(vAir.x, vAir.y, clamp(vHeight / 3.15, 0.0, 1.0));
  cardShade = clamp((gap + 0.012) / (gap + 0.012 + deep * 0.34), 0.0, 1.0);
  if (vPart.x < 0.5) {
    diffuseColor.rgb = art;
    // The print is a hair paler where the card is folded.
    vec2 edge = min(vCover, 1.0 - vCover) * 315.0;
    float fold = 1.0 - smoothstep(0.0, 1.1, min(edge.x, edge.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.56), fold * mix(0.03, 0.1, smoothstep(0.97, 1.0, vCover.y)) * cardNoise(vCover * 60.0 + vWear));
    // Years in a full crate: the record rubs a broad, faint ring into the print, heavier on the
    // side it leans on. No two covers are worn alike, and some hardly at all.
    float age = cardHash(vec2(vWear, 11.0));
    vec2 off = (vCover - 0.5) * 3.15 - (vec2(cardHash(vec2(vWear, 7.0)), cardHash(vec2(vWear, 9.0))) - 0.5) * 0.09;
    float ring = exp(-pow((length(off) - 1.43) / 0.055, 2.0));
    float heavy = (0.5 + 0.5 * dot(normalize(off), vec2(cos(age * 40.0), sin(age * 40.0)))) * mix(0.55, 1.0, cardNoise(off * 4.0 + vWear));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.56), ring * heavy * heavy * smoothstep(0.3, 1.0, age) * 0.03);
  } else if (vPart.x < 1.5) {
    diffuseColor.rgb = mix(art * 0.2, vec3(0.05), 0.7);
  } else {
    // Rubbed corners show the grey board under the print.
    // The print folds over in one quiet tone; the last row of the picture would look torn.
    vec3 tone = textureLod(uCovers, vec3(mix(vec2(0.5), at, 0.6), vLayer), 6.0).rgb;
    float rub = smoothstep(0.6, 1.0, cardNoise(vec2(along * 9.0, vWear * 3.7)) * 0.8 + cardNoise(vec2(along * 31.0, vWear)) * 0.3);
    // Many edges side by side: thinner than two pixels each, they turn into one even grey.
    float clear = 1.0 - smoothstep(0.3, 0.8, fwidth(vPart.y));
    diffuseColor.rgb = mix(tone, vec3(0.5, 0.48, 0.44), 0.12 + rub * 0.22 * clear);
    // Valleys between neighbours stay dark.
    float side = vPart.y > 0.0 ? vAir.y : 0.02;
    cardShade = mix(1.0, clamp(side / 0.09, 0.14, 1.0), mix(0.45, smoothstep(0.12, 0.5, abs(vPart.y)), clear));
    if (vPart.x > 2.5) {
      // The open side: two boards, and a paper inner sleeve in the dark between them.
      float board = smoothstep(0.26, 0.32, abs(vPart.y));
      float paper = 1.0 - smoothstep(0.03, 0.07, abs(vPart.y - 0.02 * sin(vCover.y * 9.0 + vWear)));
      diffuseColor.rgb = mix(mix(vec3(0.012), vec3(0.42, 0.41, 0.38), paper), vec3(0.34, 0.31, 0.27), board);
      cardShade *= mix(0.35, 1.0, max(board, paper * 0.8)) * mix(0.3, 1.0, smoothstep(0.0, 2.9, vHeight));
    }
  }
}
`;
const SURFACE = /* glsl */ `
roughnessFactor = vPart.x < 0.5 ? 0.55 : 0.78;
`;
const OCCLUDE = /* glsl */ `
#include <aomap_fragment>
reflectedLight.indirectDiffuse *= cardShade;
reflectedLight.indirectSpecular *= cardShade * cardShade * 0.34; // matt laminate: a sheen, not a veil over the print
reflectedLight.directDiffuse *= mix(1.0, cardShade, 0.72);
reflectedLight.directSpecular *= cardShade;
if (vPart.x > 1.5) {
  // An edge of card shows where the light falls on it. All four alike would look drawn.
  float lit = mix(0.25, 1.0, max(dot(normal, (viewMatrix * vec4(-0.5, 0.86, 0.0, 0.0)).xyz), 0.0));
  reflectedLight.indirectDiffuse *= lit;
  reflectedLight.indirectSpecular *= lit;
  reflectedLight.directDiffuse *= lit;
  reflectedLight.directSpecular *= lit;
}
`;
const GLOW = /* glsl */ `
#include <emissivemap_fragment>
if (vPart.x < 0.5) totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.1 * smoothstep(0.2, 1.8, vAir.z) + 0.2 * smoothstep(2.0, 4.0, vAir.z)) * mix(0.3, 1.0, cardShade);
`;

// Sleeves in one draw call. `covers` holds a small cover address per sleeve. What reaches below
// `floor` is not drawn.
export function createSleeves(covers, blank, floor) {
  const count = covers.length;
  const geometry = sleeveGeometry();
  const body = new InstancedBufferAttribute(new Float32Array(count * 2), 2);
  const air = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const layer = new InstancedBufferAttribute(new Float32Array(count * 2), 2);
  covers.forEach((_, i) => layer.setX(i, i));
  geometry.setAttribute('body', body);
  geometry.setAttribute('air', air);
  geometry.setAttribute('layer', layer);

  const pixels = new Uint8Array(COVER * COVER * 4 * count);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([38, 38, 40, 255], i);
  const art = new DataArrayTexture(pixels, COVER, COVER, count);
  Object.assign(art, {
    format: RGBAFormat, type: UnsignedByteType, colorSpace: SRGBColorSpace, generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 8, needsUpdate: true,
  });
  const uniforms = {
    uCovers: { value: art },
    uFirst: { value: blank },
    uSecond: { value: blank },
    uSharp: { value: new Vector2(-1, -1) },
    uSharpness: { value: new Vector2() },
  };

  const material = new MeshStandardMaterial({ name: 'sleeve', roughness: 0.4, clippingPlanes: [new Plane(new Vector3(0, 1, 0), -floor)] });
  material.defines = { ...material.defines, USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float slope = body.y * 4.0 * (1.0 - 2.0 * uv.y) / ${SIDE.toFixed(2)};
        objectNormal = normalize(vec3(objectNormal.x, objectNormal.y - slope * objectNormal.z, objectNormal.z));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}${VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${SURFACE}`)
      .replace('#include <emissivemap_fragment>', GLOW)
      .replace('#include <aomap_fragment>', OCCLUDE);
  };
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  // The shadow has to bend with the card.
  mesh.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  mesh.customDepthMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 body;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}`);
  };
  mesh.customDepthMaterial.defines = { USE_UV: '' };

  let ctx = null;
  function paint(i, from) {
    if (!ctx) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = COVER;
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    ctx.drawImage(from, 0, 0, COVER, COVER);
    pixels.set(ctx.getImageData(0, 0, COVER, COVER).data, i * COVER * COVER * 4);
    art.addLayerUpdate(i);
    art.needsUpdate = true;
  }

  const matrix = new Matrix4();
  let gone = false;
  return {
    mesh,
    place(i, frame, { thick, bow, below, above, rise }) {
      mesh.setMatrixAt(i, matrix.copy(frame));
      body.setXY(i, thick, bow);
      air.setXYZ(i, below, above, rise);
    },
    commit() {
      mesh.instanceMatrix.needsUpdate = body.needsUpdate = air.needsUpdate = true;
    },
    // Wear goes by the title: a sleeve looks the same behind the deck and in the crate.
    wear(i, title) {
      layer.setY(i, [...title].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 97, 7));
      layer.needsUpdate = true;
    },
    // Full-size covers for the two sleeves that can be seen whole.
    sharpen(slot, i, texture) {
      uniforms[slot ? 'uSecond' : 'uFirst'].value = texture;
      uniforms.uSharp.value.setComponent(slot, i);
      uniforms.uSharpness.value.setComponent(slot, 0);
    },
    fade(slot, value) { uniforms.uSharpness.value.setComponent(slot, value); },
    sharpness: (slot) => uniforms.uSharpness.value.getComponent(slot),
    paint,
    // Small covers, nearest first, a few at a time so that the page keeps moving.
    async load(order, onStep) {
      for (let at = 0; at < order.length && !gone; at += 4) {
        const batch = order.slice(at, at + 4);
        const pictures = await Promise.all(batch.map((i) => picture(covers[i])));
        if (gone) return;
        batch.forEach((i, k) => {
          if (!pictures[k]) return;
          paint(i, pictures[k]);
          pictures[k].close?.();
        });
        onStep();
      }
    },
    dispose() {
      gone = true;
      art.dispose();
      mesh.customDepthMaterial.dispose();
      mesh.dispose();
    },
  };
}
