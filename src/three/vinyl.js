import { DataTexture, FloatType, MeshStandardMaterial, NearestFilter, RedFormat, Vector3, Vector4 } from 'three';

// Record lacquer. Real grooves are V-shaped walls that all lean along the radius, so a
// record smears every light into a bow tie that stays put while the disc turns. The shader
// samples the studio along that lean instead of using one normal, opens a smooth band
// between tracks, and lets each ring glow with one band of the live spectrum.
const PARS = /* glsl */ `
varying vec3 vRecord;
varying vec3 vFromSpindle;
uniform float uTracks;
uniform float uLive;
uniform float uLamp;
uniform sampler2D uBands;
uniform vec3 uAxis;
uniform sampler2D uEtch;
uniform float uEtched;
uniform vec4 uMouth;
uniform float uLoose;
float mouth = 1.0;
float groove = 0.0;
float cutting = 0.5;
float polish = 0.12;
vec3 radial = vec3(0.0);
float hash1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float wander(float x) { float i = floor(x); float f = fract(x); return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
vec3 grooveRadiance(vec3 viewDir, vec3 n, float rough) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float lean = (float(i) - 4.0) / 4.0 * 0.82;
    sum += getIBLRadiance(viewDir, normalize(n * cos(lean) + radial * sin(lean)), rough);
  }
  return mix(getIBLRadiance(viewDir, n, polish), sum / 9.0 * (0.12 + cutting * 1.7), groove) * mouth;
}
`;

const SURFACE = /* glsl */ `
{
  float r = length(vRecord.xz);
  // Half in its sleeve, a record gets darker towards the opening. The part inside is not drawn:
  // a sleeve that bends would let it show through.
  float outside = dot(vFromSpindle, uMouth.xyz) - uMouth.w;
  if (outside < -0.03) discard;
  mouth = mix(0.05, 1.0, smoothstep(-0.03, 0.36, outside));
  radial = normalize(mat3(viewMatrix) * (vFromSpindle - uAxis * dot(vFromSpindle, uAxis)));
  float across = fwidth(r);
  float cut = smoothstep(0.618, 0.624, r) * (1.0 - smoothstep(1.462, 1.466, r));
  float side = clamp((1.462 - r) / 0.838, 0.0, 1.0);
  // Quiet bands between tracks of uneven length, about a millimetre wide. From afar they are
  // thinner than a pixel, so they get fainter instead of wider.
  float gap = 0.0;
  for (float i = max(floor(side * uTracks), 1.0); i <= min(ceil(side * uTracks), uTracks - 1.0); i++) {
    float at = (i + (hash1(i + uTracks * 7.0) - 0.5) * 0.62) / uTracks;
    gap = max(gap, 1.0 - smoothstep(0.004, 0.0075 + across, abs(side - at) * 0.838));
  }
  groove = cut * (1.0 - gap * 0.92 * min(1.0, 0.007 / (0.004 + across)));
  // The run-out: a few turns of a single groove across the smooth lacquer beside the label.
  float turn = abs(fract((r - 0.528) / 0.0245) - 0.5) * 0.0245;
  float runout = step(0.53, r) * step(r, 0.618) * (1.0 - smoothstep(0.0, across * 1.1 + 0.0006, turn));
  groove = max(groove, runout * min(1.0, 0.0016 / across));
  // Loud passages are cut wider: slow and fast variation along the radius, faded before it aliases.
  cutting = wander(r * 34.0) * 0.2
    + mix(0.5, wander(r * 96.0), 1.0 - smoothstep(0.35, 1.0, across * 96.0)) * 0.24
    + mix(0.5, wander(r * 260.0), 1.0 - smoothstep(0.45, 1.3, across * 260.0)) * 0.36
    + mix(0.5, wander(r * 900.0), 1.0 - smoothstep(0.35, 1.0, across * 900.0)) * 0.2;
  roughnessFactor = mix(0.16, 0.27 + cutting * 0.16, groove);
  diffuseColor.rgb *= mix(1.0, 0.75 + cutting * 0.6, groove);
  // The trimmed edge is matt. Polished, its hairline of light would break up into dots.
  float edge = smoothstep(1.484, 1.5, r);
  roughnessFactor = mix(roughnessFactor, 0.62, edge);
  polish = mix(polish, 0.55, edge);
  // Scratched by hand into the smooth ring beside the label, readable from the front.
  vec2 spot = vec2(atan(vRecord.x, vRecord.z) / ETCH_ARC + 0.5, (ETCH_OUTER - r) / (ETCH_OUTER - ETCH_INNER));
  if (uEtched > 0.0 && abs(spot.x - 0.5) < 0.5 && abs(spot.y - 0.5) < 0.5) {
    float cutHere = texture2D(uEtch, spot).r;
    float lip = cutHere - texture2D(uEtch, spot + vec2(0.0009, -0.05)).r;
    groove *= 1.0 - cutHere;
    // The wall that faces the light shines, the other one is in its own shade.
    roughnessFactor = mix(roughnessFactor, 0.5, cutHere);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.028) + vec3(0.62) * clamp(lip, 0.0, 1.0), cutHere * uEtched);
    diffuseColor.rgb += vec3(0.03) * clamp(-lip, 0.0, 1.0);
  }
}
`;

// In the air a record turns through the angle where a lamp is mirrored. Taken as a flat plate it
// would light up all over at once; its grooves only answer in a bow tie.
const GLINT = /* glsl */ `
reflectedLight.directDiffuse *= mouth;
reflectedLight.directSpecular *= mouth;
#if NUM_DIR_LIGHTS > 0
if (uLoose > 0.001) {
  vec3 along = cross(normalize(mat3(viewMatrix) * uAxis), radial);
  float off = dot(normalize(geometryViewDir + directionalLights[0].direction), along) / 0.09;
  reflectedLight.directSpecular *= mix(1.0, mix(0.15, exp(-off * off), groove), uLoose);
}
#endif
`;

const GLOW = /* glsl */ `
if (uLamp > 0.001) {
  // The stylus lamp rakes across the grooves from the front edge.
  vec2 away = (vFromSpindle.xz - vec2(0.84, 1.2)) / vec2(0.34, 0.5);
  float fine = 0.7 + 0.6 * wander(length(vRecord.xz) * 210.0);
  totalEmissiveRadiance += vec3(1.0, 0.84, 0.62) * exp(-dot(away, away) * 2.2) * 0.085 * uLamp * fine * (0.35 + 0.65 * groove);
}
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

// Where the etching lies: radii in scene units, and the arc it may fill.
export const ETCH = { inner: 0.545, outer: 0.607, arc: 1.75 };
const DEFINES = `
#define ETCH_INNER ${ETCH.inner}
#define ETCH_OUTER ${ETCH.outer}
#define ETCH_ARC ${ETCH.arc}
`;

export function vinylMaterial(meshMatrix) {
  const bands = new DataTexture(new Float32Array(34), 34, 1, RedFormat, FloatType);
  bands.minFilter = bands.magFilter = NearestFilter;
  const uniforms = {
    uRecord: { value: meshMatrix },
    uTracks: { value: 1 },
    uLive: { value: 0 },
    uLamp: { value: 0 },
    uBands: { value: bands },
    uAxis: { value: new Vector3(0, 1, 0) },
    uCentre: { value: new Vector3() },
    uEtch: { value: null },
    uEtched: { value: 0 },
    uMouth: { value: new Vector4(1, 0, 0, -100) },
    uLoose: { value: 0 },
  };
  const material = new MeshStandardMaterial({ name: 'vinyl', color: '#0a0a0c', roughness: 0.3 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform mat4 uRecord;\nuniform vec3 uCentre;\nvarying vec3 vRecord;\nvarying vec3 vFromSpindle;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRecord = (uRecord * vec4(position, 1.0)).xyz;\nvFromSpindle = (modelMatrix * vec4(position, 1.0)).xyz - uCentre;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>\n${DEFINES}${PARS}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${SURFACE}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${GLOW}`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${GLINT}`)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance = grooveRadiance(geometryViewDir, geometryNormal, material.roughness);');
  };
  return {
    material,
    // For a record that is not lying on the deck: where it is and which way it faces.
    setPlace: (matrix) => {
      uniforms.uCentre.value.setFromMatrixPosition(matrix);
      uniforms.uAxis.value.setFromMatrixColumn(matrix, 1).normalize();
    },
    // `edge`: distance from the spindle to the opening of its sleeve, along the sleeve's x axis,
    // or its y axis for a record that goes in from above.
    setMouth: (sleeve, edge, upwards = false) => {
      const [x, y, z] = sleeve.elements.slice(upwards ? 4 : 0);
      uniforms.uMouth.value.set(x, y, z, edge);
    },
    // 0 lying flat or upright in its sleeve, 1 half way between the two.
    setLoose: (amount) => { uniforms.uLoose.value = amount; },
    setEtch: (texture) => {
      uniforms.uEtch.value = texture;
      uniforms.uEtched.value = 1;
    },
    setLamp: (strength) => { uniforms.uLamp.value = strength; },
    // A record has two sides.
    setTracks: (count) => { uniforms.uTracks.value = Math.min(Math.max(Math.ceil((count || 1) / 2), 1), 12); },
    setBands: (levels, strength) => {
      bands.image.data.set(levels);
      bands.needsUpdate = true;
      uniforms.uLive.value = strength;
    },
  };
}
