import { Mesh, MeshStandardMaterial, PlaneGeometry, ShaderChunk, Vector2, Vector4 } from 'three';

// The long dark top that everything in the room stands on. Only as much of it is there as the
// light reaches: a pool under each object, fading into the page. Objects leave a soft dark patch
// under themselves, darkest right where they touch the wood.
const PARS = /* glsl */ `
uniform vec2 uPoolAt[2];
uniform vec2 uPool[2];
uniform vec4 uFoot[2];
uniform float uCast;
varying vec2 vTop;
float speck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + 1.0), f.x), f.y);
}
vec4 erf4(vec4 x) {
  vec4 s = sign(x);
  vec4 a = abs(x);
  x = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
  x *= x;
  return s - s / (x * x);
}
// A blurred rectangle: x0, z0, x1, z1.
float foot(vec4 box, float blur) {
  vec4 edge = 0.5 + 0.5 * erf4(vec4(vTop - box.xy, vTop - box.zw) * (0.7071 / blur));
  return (edge.x - edge.z) * (edge.y - edge.w);
}
float under(vec4 box, float strength) {
  float near = foot(box, 0.045);
  return 1.0 - strength * (1.0 - (1.0 - 0.62 * foot(box, 0.32)) * (1.0 - 0.46 * foot(box, 0.11)) * (1.0 - 0.6 * near) * (1.0 - 0.6 * near));
}
float pool(int i) {
  float reach = min(length(vTop - uPoolAt[i]) / uPool[i].x, 1.0);
  return pow(1.0 - reach * reach, 2.2) * uPool[i].y;
}
float shade = 1.0;
`;
const COLOUR = /* glsl */ `
{
  shade = under(uFoot[0], 1.0) * under(uFoot[1], step(0.001, uPool[1].y));
  // Oak, stained nearly black: long quiet figure, and pores that only show from close up.
  float fibre = 0.5;
  float near = 1.0 - smoothstep(0.35, 1.1, fwidth(vTop.y) * 60.0);
  if (near > 0.0) fibre = mix(0.5, cloud(vec2(vTop.x * 1.1, vTop.y * 46.0)) * 0.6 + cloud(vec2(vTop.x * 3.0, vTop.y * 120.0)) * 0.4, near);
  float figure = cloud(vec2(vTop.x * 0.22, vTop.y * 3.1 + cloud(vTop * vec2(0.5, 1.4)) * 1.8));
  float pores = cloud(vec2(vTop.x * 0.5, vTop.y * 13.0 + figure * 2.0)) * 0.55 + cloud(vec2(vTop.x * 0.9, vTop.y * 29.0)) * 0.45;
  float wood = fibre * 0.3 + pores * 0.4 + figure * 0.3;
  diffuseColor.rgb *= mix(0.35, 1.65, wood) * shade;
  roughnessFactor -= wood * 0.22;
  diffuseColor.a = lit;
}
`;

// Shadows on the table are as strong as uCast says: the turntable is lit from behind, and the
// dark in front of it would swallow the table's edge of light.
const SHADED = ShaderChunk.lights_fragment_begin.replace(/\? getShadow\(/g, '? 1.0 - uCast + uCast * getShadow(');

// `spots`: two of { at: [x, z], reach, foot: [x0, z0, x1, z1] }; light(0) leaves only the first lit.
export function createTable(y, spots) {
  const uniforms = {
    uPoolAt: { value: spots.map(({ at }) => new Vector2(...at)) },
    uPool: { value: spots.map(({ reach }, i) => new Vector2(reach, i ? 0 : 1)) },
    uCast: { value: 0 },
    uFoot: { value: spots.map(({ foot }) => new Vector4(...foot)) },
  };
  const material = new MeshStandardMaterial({ name: 'table', color: '#151518', roughness: 0.9, transparent: true, depthWrite: false, dithering: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTop;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTop = (modelMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfloat lit = 1.0 - (1.0 - pool(0)) * (1.0 - pool(1));\nif (lit < 0.003) discard;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${COLOUR}`)
      .replace('#include <lights_fragment_begin>', SHADED)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= shade;\nreflectedLight.indirectSpecular *= shade;');
  };
  const left = Math.min(...spots.map(({ at, reach }) => at[0] - reach));
  const right = Math.max(...spots.map(({ at, reach }) => at[0] + reach));
  const back = Math.min(...spots.map(({ at, reach }) => at[1] - reach));
  const front = Math.max(...spots.map(({ at, reach }) => at[1] + reach));
  const mesh = new Mesh(new PlaneGeometry(right - left, front - back), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((left + right) / 2, y, (front + back) / 2);
  mesh.receiveShadow = true;
  return {
    mesh,
    light(share) {
      uniforms.uPool.value[1].y = share * 0.68;
      uniforms.uCast.value = share * 0.75;
    },
  };
}
