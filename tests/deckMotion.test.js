import { describe, expect, test } from 'vitest';
import {
  ARM_LENGTH, bearing, cue, distanceToArm, INNER, OUTER, overRecord, PIVOT, PLAY_SPEED, progressForYaw, radiusForYaw, REST_YAW, spin,
  yawForProgress, yawForRadius, yawTowards,
} from '../src/three/deckMotion';

describe('tonearm geometry', () => {
  test('yaw and radius are inverses across the playable band', () => {
    for (let radius = INNER; radius <= OUTER; radius += 7) {
      expect(radiusForYaw(yawForRadius(radius))).toBeCloseTo(radius, 6);
    }
  });

  test('the needle travels inwards as the song goes on', () => {
    const radii = [0, 0.25, 0.5, 0.75, 1].map((progress) => radiusForYaw(yawForProgress(progress)));
    expect(radii).toEqual([...radii].sort((a, b) => b - a));
    expect(radii[0]).toBeCloseTo(OUTER, 6);
    expect(radii.at(-1)).toBeCloseTo(INNER, 6);
  });

  test('progress survives the round trip and stays between 0 and 1', () => {
    expect(progressForYaw(yawForProgress(0.37))).toBeCloseTo(0.37, 6);
    expect(yawForProgress(1.8)).toBe(yawForProgress(1));
    expect(progressForYaw(REST_YAW)).toBe(0);
  });

  test('the parked arm is clear of the record', () => {
    expect(overRecord(REST_YAW)).toBe(false);
    expect(overRecord(yawForProgress(0.5))).toBe(true);
  });

  test('a dragged arm keeps to its travel', () => {
    expect(yawTowards(5000, 0)).toBe(REST_YAW);
    expect(yawTowards(-5000, 0)).toBeCloseTo(yawForRadius(INNER), 6);
  });

  test('the arm can be taken by the headshell and by the bend of the tube', () => {
    const yaw = yawForProgress(0.3);
    const at = (side, along) => [
      PIVOT[0] + along * Math.sin(yaw) + side * Math.cos(yaw),
      PIVOT[1] - along * Math.cos(yaw) + side * Math.sin(yaw),
    ];
    expect(distanceToArm(...at(0, ARM_LENGTH), yaw)).toBeCloseTo(0, 6);
    expect(distanceToArm(...at(32.6, 133), yaw)).toBeCloseTo(0, 6);
    expect(distanceToArm(...at(-32.6, 133), yaw)).toBeGreaterThan(40);
    const bend = at(32.6, 133);
    expect(yawTowards(...bend, yaw - bearing(...bend))).toBeCloseTo(yaw, 6);
  });
});

describe('motor', () => {
  const after = (seconds, speed, playing, pitch) => {
    for (let t = 0; t < seconds; t += 1 / 60) speed = spin(speed, playing, 1 / 60, pitch);
    return speed;
  };

  test('reaches 33⅓ rpm in about a second and follows the pitch fader', () => {
    expect(after(1.2, 0, true)).toBeGreaterThan(PLAY_SPEED * 0.95);
    expect(after(5, 0, true, 1.08)).toBeCloseTo(PLAY_SPEED * 1.08, 1);
  });

  test('coasts to a stop instead of freezing', () => {
    expect(after(0.3, PLAY_SPEED, false)).toBeGreaterThan(PLAY_SPEED * 0.5);
    expect(after(6, PLAY_SPEED, false)).toBeLessThan(1);
  });
});

describe('cueing', () => {
  const run = (state, target, down, seconds) => {
    const trace = [state];
    for (let t = 0; t < seconds; t += 1 / 60) trace.push(cue(trace.at(-1), target, down, 1 / 60));
    return trace;
  };

  test('lifts, swings to the groove and lands there', () => {
    const target = yawForProgress(0);
    const trace = run({ yaw: REST_YAW, lift: 0 }, target, true, 4);
    expect(trace.at(-1).yaw).toBeCloseTo(target, 3);
    expect(trace.at(-1).lift).toBe(0);
    // Never drags the stylus sideways through the grooves.
    trace.slice(1).forEach((step, index) => {
      if (Math.abs(step.yaw - trace[index].yaw) > 0.004) expect(trace[index].lift).toBeGreaterThan(0.75);
    });
  });

  test('does not overshoot after a long frame', () => {
    const target = yawForProgress(0.5);
    const { yaw } = cue({ yaw: target - 0.02, lift: 1 }, target, true, 5);
    expect(yaw).toBeLessThanOrEqual(target + 1e-9);
  });
});
