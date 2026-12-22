import { DataTexture, FloatType, MeshStandardMaterial, NearestFilter, RedFormat } from 'three';

// Record lacquer. Real grooves are V-shaped walls that all lean along the radius, so a
// record smears every light into a bow tie that stays put while the disc turns. The shader
// samples the studio along that lean instead of using one normal, opens a smooth band
// between tracks, and lets each ring glow with one band of the live spectrum.
const PARS = /* glsl */ `
varying vec3 vRecord;
varying vec3 vFromSpindle;
uniform float uTracks;
uniform float uLive;
uniform sampler2D uBands;
float groove = 0.0;
vec3 radial = vec3(0.0);
float hash1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float wander(float x) { float i = floor(x); float f = fract(x); return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
vec3 grooveRadiance(vec3 viewDir, vec3 n, float rough) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float lean = (float(i) - 4.0) / 4.0 * 0.82;
    sum += getIBLRadiance(viewDir, normalize(n * cos(lean) + radial * sin(lean)), rough);
  }
  return mix(getIBLRadiance(viewDir, n, 0.12), sum / 9.0 * 1.5, groove);
}
`;

const SURFACE = /* glsl */ `
{
  float r = length(vRecord.xz);
  radial = normalize(mat3(viewMatrix) * vec3(vFromSpindle.x, 0.0, vFromSpindle.z));
  float across = fwidth(r);
  float cut = smoothstep(0.618, 0.624, r) * (1.0 - smoothstep(1.462, 1.466, r));
  float side = clamp((1.462 - r) / 0.838, 0.0, 1.0);
  // Quiet bands between tracks: evenly shared side, cut about a millimetre wide.
  float track = side * uTracks;
  float gap = 1.0 - smoothstep(0.004, 0.0075 + across, abs(track - floor(track + 0.5)) / uTracks * 0.838);
  if (track < 0.5 || track > uTracks - 0.5) gap = 0.0;
  groove = cut * (1.0 - gap * 0.92);
  // Loud passages are cut wider: slow and fast variation along the radius, faded before it aliases.
  float cutting = wander(r * 34.0) * 0.5
    + wander(r * 210.0) * 0.3 * (1.0 - smoothstep(0.2, 0.7, across * 210.0))
    + wander(r * 900.0) * 0.4 * (1.0 - smoothstep(0.2, 0.7, across * 900.0));
  roughnessFactor = mix(0.16, 0.27 + cutting * 0.16, groove);
  diffuseColor.rgb *= mix(1.0, 0.75 + cutting * 0.6, groove);
}
`;

const GLOW = /* glsl */ `
if (uLive > 0.001) {
  float r = length(vRecord.xz);
  float ring = clamp((1.455 - r) / 0.83, 0.0, 0.9999) * 34.0;
  float level = texture2D(uBands, vec2((floor(ring) + 0.5) / 34.0, 0.5)).r * uLive;
  // Far away the rings are thinner than a pixel; fade them before they shimmer.
  float clear = 1.0 - smoothstep(0.16, 0.5, fwidth((1.455 - r) / 0.83 * 34.0));
  float body = clear * smoothstep(0.42, 0.08, abs(fract(ring) - 0.5));
  float turn = atan(vRecord.z, vRecord.x) / 6.2831853 + 0.5;
  float arc = fract(turn * 3.0 - floor(ring) * 0.38197 * 3.0);
  float sweep = (0.35 + level * 1.5) * 3.0 / 6.2831853;
  float lit = smoothstep(0.0, 0.03, arc) * (1.0 - smoothstep(sweep, sweep + 0.05, arc));
  totalEmissiveRadiance += vec3(0.93, 0.925, 0.9) * smoothstep(0.22, 0.95, level) * 0.62 * lit * body * groove;
}
`;

export function vinylMaterial(meshMatrix) {
  const bands = new DataTexture(new Float32Array(34), 34, 1, RedFormat, FloatType);
  bands.minFilter = bands.magFilter = NearestFilter;
  const uniforms = {
    uRecord: { value: meshMatrix },
    uTracks: { value: 1 },
    uLive: { value: 0 },
    uBands: { value: bands },
  };
  const material = new MeshStandardMaterial({ name: 'vinyl', color: '#0a0a0c', roughness: 0.3, envMapIntensity: 1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform mat4 uRecord;\nvarying vec3 vRecord;\nvarying vec3 vFromSpindle;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRecord = (uRecord * vec4(position, 1.0)).xyz;\nvFromSpindle = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>\n${PARS}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${SURFACE}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${GLOW}`)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance = grooveRadiance(geometryViewDir, geometryNormal, material.roughness);');
  };
  return {
    material,
    setTracks: (count) => { uniforms.uTracks.value = Math.min(Math.max(count || 1, 1), 24); },
    setBands: (levels, strength) => {
      bands.image.data.set(levels);
      bands.needsUpdate = true;
      uniforms.uLive.value = strength;
    },
  };
}
