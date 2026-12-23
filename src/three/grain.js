// Surface detail that would otherwise need textures, worked out from the position on the piano.
const NOISE = /* glsl */ `
varying vec3 vGrain;
float speck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + 1.0), f.x), f.y);
}
`;

const SURFACES = {
  // Boards glued edge to edge, their year rings running towards the tail of the case.
  spruce: /* glsl */ `
    vec2 board = mat2(0.819, -0.574, 0.574, 0.819) * vGrain.xz;
    float plank = floor(board.x * 4.2);
    float seen = 1.0 - smoothstep(0.3, 1.0, fwidth(board.x) * 130.0);
    float rings = cloud(vec2(board.x * 130.0 + cloud(board * 3.0) * 5.0, board.y * 1.5));
    float broad = cloud(vec2(board.x * 26.0, board.y * 0.7));
    diffuseColor.rgb *= 0.86 + speck(vec2(plank, 3.0)) * 0.14 + (broad - 0.5) * 0.2 + (rings - 0.5) * 0.34 * seen;`,
  // Bronzed cast iron: a faint orange peel under the lacquer.
  plate: /* glsl */ `
    float peel = cloud(vGrain.xz * 90.0) * 0.5 + cloud(vGrain.xz * 210.0) * 0.5;
    float close = 1.0 - smoothstep(0.4, 1.2, fwidth(vGrain.x) * 210.0);
    roughnessFactor += (peel - 0.5) * 0.22 * close + (cloud(vGrain.xz * 3.0) - 0.5) * 0.08;
    diffuseColor.rgb *= 0.95 + peel * 0.1 * close;`,
};

export function grain(material, surface) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrain;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n{${SURFACES[surface]}\n}`);
  };
  material.customProgramCacheKey = () => `grain-${surface}`;
}
