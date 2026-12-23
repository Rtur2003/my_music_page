import { describe, expect, test } from 'vitest';
import { BACKWARD, createRack, FORWARD, INNER_DEPTH, liftOf, thickness } from '../src/three/crateMotion';

const rack = (count = 61) => createRack(Array.from({ length: count }, (_, i) => thickness(i % 14)));
const run = (it, seconds, each) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    it.step(1 / 60);
    each?.(t);
  }
};
const ordered = (it) => {
  for (let i = 1; i < it.count; i++) if (it.lean[i] > it.lean[i - 1] + 1e-4 || it.foot[i] > it.foot[i - 1]) return i;
  return 0;
};

describe('record crate', () => {
  test('everything stands between the boards, in order', () => {
    const it = rack();
    it.finish();
    expect(ordered(it)).toBe(0);
    expect(it.foot[0]).toBeLessThan(INNER_DEPTH / 2);
    expect(it.foot.at(-1)).toBeGreaterThan(-INNER_DEPTH / 2);
  });

  test('a long catalogue packs tighter and still fits', () => {
    const it = rack(140);
    it.finish();
    expect(ordered(it)).toBe(0);
    expect(it.foot.at(-1)).toBeGreaterThan(-INNER_DEPTH / 2);
  });

  test('going to a sleeve sends those before it to the front and draws it up', () => {
    const it = rack();
    it.finish();
    it.seek(20);
    run(it, 3);
    expect(it.flipped).toBe(20);
    expect(it.lean[0]).toBeCloseTo(FORWARD, 1);
    expect(it.lean[40]).toBeCloseTo(-BACKWARD, 1);
    expect(it.rise[20]).toBeCloseTo(liftOf(20), 0);
    expect(it.shown).toBe(true);
  });

  test('sleeves never pass through each other, also when the visitor changes their mind', () => {
    const it = rack();
    it.finish();
    let worst = 0;
    const goals = [30, 4, 5, 60, 0, 22];
    for (const goal of goals) {
      it.seek(goal);
      run(it, 0.35, () => {
        for (let i = 1; i < it.count; i++) worst = Math.max(worst, it.lean[i] - it.lean[i - 1]);
      });
    }
    expect(worst).toBeLessThan(0.02);
    run(it, 3);
    expect(it.flipped).toBe(22);
    expect(ordered(it)).toBe(0);
  });

  test('it comes to rest, near and far', () => {
    const it = rack();
    it.finish();
    for (const [goal, within] of [[1, 2], [60, 3.2], [0, 3.2]]) {
      it.seek(goal);
      let time = 0;
      while (it.step(1 / 60) && time < 6) time += 1 / 60;
      expect(time).toBeLessThan(within);
    }
  });
});
