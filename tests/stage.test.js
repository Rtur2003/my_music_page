import { expect, test } from 'vitest';
import { PMREMGenerator } from 'three';

// stage.js compiles the generator's shaders ahead of time through these.
test('three.js still has the insides the shader warm-up relies on', () => {
  const generator = new PMREMGenerator({});
  expect(generator._cubeMapGenerator.render).toBeTypeOf('function');
  expect(generator._allocateTarget).toBeTypeOf('function');
});
