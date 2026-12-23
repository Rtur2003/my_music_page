// Surface detail that would otherwise need textures, worked out from the position in the scene.
const NOISE = /* glsl */ `
varying vec3 vGrain;
varying vec3 vFacing;
float speck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + 1.0), f.x), f.y);
}
`;

// Inside the crate the light only comes from above.
const SHELTER = /* glsl */ `
float shelter(vec3 p) {
  float within = step(abs(p.x), 1.632) * step(abs(p.z), 1.652);
  float rim = mix(1.7, 2.68, smoothstep(0.98, -0.78, p.z));
  return mix(1.0, mix(0.16, 0.9, exp(-max(rim - p.y, 0.0) * 1.5)), within);
}
`;

// Glue lines around the fingers, where two boards take turns every 20 mm at a corner.
const JOINT = /* glsl */ `
float joint(vec3 p, float cutEdge) {
  vec2 over = vec2(abs(p.x) - 1.63, abs(p.z) - 1.65);
  if (min(over.x, over.y) < -0.004 || p.y > mix(2.6, 1.6, step(0.0, p.z))) return 1.0;
  float wide = fwidth(p.y);
  float level = abs(fract((p.y - 0.08) / 0.2 + 0.5) - 0.5) * 0.2;
  float upright = cutEdge > 0.5 ? min(abs(over.x), abs(over.y)) : 1.0;
  float line = 1.0 - smoothstep(0.002, 0.004 + wide, min(level, upright));
  return 1.0 - line * 0.7 * min(1.0, 0.006 / wide);
}
`;

// The cut edge of 12 mm birch ply: seven veneers, long grain and end grain in turn.
const ply = (depth, along, up) => /* glsl */ `
    float layer = clamp(${depth}, 0.0, 0.999) * 7.0;
    vec2 cut = vec2(${along}, ${up});
    float clear = 1.0 - smoothstep(0.5, 1.15, fwidth(layer));
    float turned = mod(floor(layer), 2.0);
    float glue = smoothstep(0.36, 0.5, abs(fract(layer) - 0.5));
    // Finer than a pixel, the pores would line up into a pattern.
    float fine = 1.0 - smoothstep(0.3, 0.9, max(fwidth(cut.x), fwidth(cut.y)) * 150.0);
    float pores = mix(0.5, cloud(mat2(0.8, -0.6, 0.6, 0.8) * cut * 150.0 + floor(layer) * 9.0), fine);
    float streaks = cloud(cut * vec2(9.0, 9.0) + floor(layer) * 5.0);
    float shade = mix(1.12 + (streaks - 0.5) * 0.16, 0.7 + (pores - 0.5) * 0.4, turned) * (1.0 - glue * 0.38);
    diffuseColor.rgb *= mix(0.88, shade, clear) * (0.9 + cloud(cut * 2.3) * 0.2) * joint(vGrain, 1.0);
    roughnessFactor += turned * clear * 0.14;
    diffuseColor.rgb *= shelter(vGrain);`;

const SURFACES = {
  // Boards glued edge to edge, their year rings running towards the tail of the case.
  spruce: /* glsl */ `
    vec2 board = mat2(0.819, -0.574, 0.574, 0.819) * vGrain.xz;
    float plank = floor(board.x * 4.2);
    float seen = 1.0 - smoothstep(0.3, 1.0, fwidth(board.x) * 130.0);
    float rings = cloud(vec2(board.x * 130.0 + cloud(board * 3.0) * 5.0, board.y * 1.5));
    float broad = cloud(vec2(board.x * 26.0, board.y * 0.7));
    diffuseColor.rgb *= 0.86 + speck(vec2(plank, 3.0)) * 0.14 + (broad - 0.5) * 0.2 + (rings - 0.5) * 0.34 * seen;`,
  // Bronzed cast iron: a faint orange peel under the lacquer, on the sides of its ribs as well.
  plate: /* glsl */ `
    vec2 skin = abs(vFacing.y) > 0.5 ? vGrain.xz : vec2(abs(vFacing.x) > abs(vFacing.z) ? vGrain.z : vGrain.x, vGrain.y);
    float peel = cloud(skin * 90.0) * 0.5 + cloud(skin * 210.0) * 0.5;
    float close = 1.0 - smoothstep(0.4, 1.2, max(fwidth(vGrain.x), fwidth(vGrain.z)) * 210.0);
    roughnessFactor += (peel - 0.5) * 0.22 * close + (cloud(skin * 3.0) - 0.5) * 0.08;
    diffuseColor.rgb *= 0.95 + peel * 0.1 * close;`,
  // Birch veneer under black stain: the figure runs lengthwise and stays a shade browner.
  stain: /* glsl */ `
    float across = step(0.5, abs(vFacing.x));
    vec2 run = vec2(mix(vGrain.x, vGrain.z, across), mix(vGrain.y, vGrain.x, step(0.5, abs(vFacing.y))));
    float seed = across * 7.0 + step(0.0, vGrain.x + vGrain.z) * 3.0;
    float figure = cloud(vec2(run.x * 0.9 + seed, run.y * 5.0 + cloud(run * vec2(1.3, 2.2) + seed) * 2.6));
    float fibre = 0.5;
    float near = 1.0 - smoothstep(0.35, 1.1, fwidth(run.y) * 120.0);
    if (near > 0.0) fibre = mix(0.5, cloud(vec2(run.x * 7.0, run.y * 90.0)) * 0.6 + cloud(vec2(run.x * 15.0, run.y * 210.0)) * 0.4, near);
    // Coarser pores keep the grain alive from where the fibres can no longer be seen.
    float pores = cloud(vec2(run.x * 1.7 + seed, run.y * 26.0 + figure * 3.0));
    pores = mix(pores, cloud(vec2(run.x * 3.1, run.y * 55.0 + figure * 5.0)), 0.45);
    diffuseColor.rgb *= mix(vec3(0.45), vec3(2.1, 1.75, 1.5), figure * 0.4 + pores * 0.32 + fibre * 0.28);
    roughnessFactor += (fibre - 0.5) * 0.36 - figure * 0.12;
    diffuseColor.rgb *= joint(vGrain, 0.0);
    diffuseColor.rgb *= shelter(vGrain);`,
  // Drawn over with fine wire, sideways.
  brass: /* glsl */ `
    float wire = cloud(vec2(vGrain.x * 7.0, vGrain.y * 330.0)) * 0.6 + cloud(vec2(vGrain.x * 19.0, vGrain.y * 640.0)) * 0.4;
    float seen = 1.0 - smoothstep(0.3, 1.1, fwidth(vGrain.y) * 330.0);
    roughnessFactor += (wire - 0.5) * 0.2 * seen + (cloud(vGrain.xy * 5.0) - 0.5) * 0.1;
    diffuseColor.rgb *= 0.92 + (wire - 0.5) * 0.3 * seen;`,
  plyX: ply('(abs(vGrain.x) - 1.63) / 0.12', 'vGrain.z', 'vGrain.y'),
  plyY: ply('(abs(vGrain.z) - 1.65) / 0.12', 'vGrain.x', 'vGrain.y'),
};

// Rolled sheet is never quite flat, and neither is a casting: a slight belly lets the light run
// across it, and sand leaves small pits that glitter from close up.
const NORMALS = {
  plate: /* glsl */ `
    if (vFacing.y > 0.5) {
      // Turned against each other, or the lattice of the noise would show.
      vec2 sand = mat2(0.8, -0.6, 0.6, 0.8) * vGrain.xz * 97.0;
      vec2 fine = mat2(0.39, -0.92, 0.92, 0.39) * vGrain.xz * 171.0;
      vec2 pit = vec2(cloud(sand) + cloud(fine), cloud(sand.yx + 40.0) + cloud(fine.yx + 71.0)) * 0.5 - 0.5;
      pit *= 1.0 - smoothstep(0.25, 0.8, fwidth(vGrain.x) * 97.0);
      vec2 belly = vec2(vGrain.x * 0.13, (vGrain.z + 3.4) * 0.07) + (vec2(cloud(vGrain.xz * 1.6), cloud(vGrain.zx * 1.6 + 9.0)) - 0.5) * 0.08;
      normal = normalize(normal + mat3(viewMatrix) * vec3(belly.x + pit.x * 0.1, 0.0, belly.y + pit.y * 0.1));
    }`,
  brass: /* glsl */ `
    normal = normalize(normal + mat3(viewMatrix) * vec3(vGrain.x * 0.42, (vGrain.y - 0.92) * 0.8, 0.0));`,
};

// `origin`: where the object stands in the scene.
export function grain(material, surface, origin = [0, 0, 0]) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrainAt = { value: origin };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGrainAt;\nvarying vec3 vGrain;\nvarying vec3 vFacing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = (modelMatrix * vec4(position, 1.0)).xyz - uGrainAt;\nvFacing = mat3(modelMatrix) * normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}${SHELTER}${JOINT}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n{${SURFACES[surface]}\n}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${NORMALS[surface] ?? ''}`);
  };
  material.customProgramCacheKey = () => `grain-${surface}`;
}
