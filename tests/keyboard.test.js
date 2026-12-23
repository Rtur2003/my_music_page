import { describe, expect, test } from 'vitest';
import { isBlack, keyAt, keyForCode, MIDDLE_C, noteName, shiftOctave } from '../src/three/keyboard';

test('88 keys, 36 of them black', () => {
  expect(Array.from({ length: 88 }, (_, key) => key).filter(isBlack)).toHaveLength(36);
});

test('notes are named in both languages', () => {
  expect([0, MIDDLE_C, 48, 87].map((key) => noteName(key))).toEqual(['A0', 'C4', 'A4', 'C8']);
  expect(noteName(MIDDLE_C, 'tr')).toBe('Do4');
  expect(noteName(MIDDLE_C + 1, 'tr')).toBe('Do♯4');
});

describe('computer keyboard', () => {
  test('the home row plays white keys, the row above it black ones', () => {
    expect(['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG'].map((code) => isBlack(keyForCode(code)))).toEqual(Array(5).fill(false));
    expect(['KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU'].map((code) => isBlack(keyForCode(code)))).toEqual(Array(5).fill(true));
  });

  test('other keys and notes off the end of the piano stay silent', () => {
    expect(keyForCode('KeyA')).toBe(MIDDLE_C);
    expect(keyForCode('Enter')).toBeNull();
    expect(keyForCode('toString')).toBeNull();
    expect(keyForCode('Quote', 3)).toBeNull();
    expect(shiftOctave(3, 1)).toBe(3);
    expect(shiftOctave(-3, -1)).toBe(-3);
  });
});

test('a finger between two white keys on the black one hits the black one', () => {
  const boxes = [
    { x0: 0, x1: 2, z0: 0, z1: 10 },
    { x0: 1.5, x1: 2.5, z0: 0, z1: 6 },
    { x0: 2, x1: 4, z0: 0, z1: 10 },
  ];
  expect(keyAt(boxes, 1.8, 3)).toBe(1);
  expect(keyAt(boxes, 1.8, 8)).toBe(0);
  expect(keyAt(boxes, 3, 8)).toBe(2);
  expect(keyAt(boxes, 9, 8)).toBeNull();
});

test('a finger on the gap between two white keys still plays', () => {
  const boxes = [{ x0: 0, x1: 2, z0: 0, z1: 10 }, { x0: 1.5, x1: 2.6, z0: 0, z1: 6 }, { x0: 2.1, x1: 4.1, z0: 0, z1: 10 }];
  expect(keyAt(boxes, 2.05, 8)).not.toBeNull();
  expect(keyAt(boxes, 4.5, 8)).toBeNull();
});
