import { expect, test } from 'vitest';
import { keyFrequency, keyLevels, KEYS } from '../src/player/spectrum';

const HZ_PER_BIN = 48000 / 16384;
const hear = (tones) => {
  const bins = new Uint8Array(8192);
  for (const [frequency, level] of tones) bins[Math.round(frequency / HZ_PER_BIN)] = level * 255;
  const out = keyLevels(bins, HZ_PER_BIN, new Float32Array(KEYS));
  return [...out.keys()].filter((key) => out[key] > 0);
};

test('concert pitch', () => {
  expect(keyFrequency(48)).toBeCloseTo(440, 6);
  expect(keyFrequency(87)).toBeCloseTo(4186, 0);
});

test('silence presses nothing', () => {
  expect(hear([])).toEqual([]);
});

test('a chord presses its own keys', () => {
  const chord = [51, 55, 58];
  expect(hear(chord.map((key) => [keyFrequency(key), 0.9]))).toEqual(chord);
});

test('overtones of one string do not press more keys', () => {
  const low = keyFrequency(51);
  expect(hear([[low, 1], [low * 2, 0.85], [low * 3, 0.8], [low * 4, 0.75]])).toEqual([51]);
});
