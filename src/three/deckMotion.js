// The turntable's mechanics, free of three.js. Millimetres and radians, seen from above:
// the spindle is the origin, x right, y towards the back, positive yaw anticlockwise.
// The numbers match models/turntable.py.
export const PIVOT = [198.2, 83.5];
export const ARM_LENGTH = 230;
export const OUTER = 146;
export const INNER = 62;
export const REST_YAW = (-9.6 * Math.PI) / 180;
export const PLAY_SPEED = 200; // degrees per second, 33⅓ rpm

const REACH = Math.hypot(...PIVOT);
const LEAN = Math.atan2(PIVOT[1], PIVOT[0]);
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

// Arm yaw that puts the stylus at a given distance from the spindle, and back.
export const yawForRadius = (radius) =>
  LEAN + Math.asin((radius * radius - REACH * REACH - ARM_LENGTH * ARM_LENGTH) / (2 * REACH * ARM_LENGTH));
export const radiusForYaw = (yaw) =>
  Math.sqrt(REACH * REACH + ARM_LENGTH * ARM_LENGTH + 2 * REACH * ARM_LENGTH * Math.sin(yaw - LEAN));

export const yawForProgress = (progress) => yawForRadius(OUTER + (INNER - OUTER) * clamp(progress, 0, 1));
export const progressForYaw = (yaw) => clamp((OUTER - radiusForYaw(yaw)) / (OUTER - INNER), 0, 1);
export const overRecord = (yaw) => radiusForYaw(yaw) < OUTER + 4;

export const bearing = (x, y) => Math.atan2(x - PIVOT[0], PIVOT[1] - y);
// Yaw that points the arm at a spot on the deck, kept within its travel. `slip` is how far
// beside the stylus line the arm was taken hold of.
export const yawTowards = (x, y, slip = 0) => clamp(bearing(x, y) + slip, yawForRadius(INNER), REST_YAW);

// The outer half of the S-shaped tube down to the stylus: [sideways, along] from the pivot.
const TUBE = [[10.6, 69], [25.8, 102], [32.6, 133], [27.5, 162], [0, 230], [0, 248]];
export function distanceToArm(x, y, yaw) {
  const [dx, dy] = [x - PIVOT[0], y - PIVOT[1]];
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const [side, along] = [dx * cos + dy * sin, dx * sin - dy * cos];
  let nearest = Infinity;
  for (let i = 1; i < TUBE.length; i++) {
    const [[s0, a0], [s1, a1]] = [TUBE[i - 1], TUBE[i]];
    const [ds, da] = [s1 - s0, a1 - a0];
    const share = clamp(((side - s0) * ds + (along - a0) * da) / (ds * ds + da * da), 0, 1);
    nearest = Math.min(nearest, Math.hypot(side - s0 - ds * share, along - a0 - da * share));
  }
  return nearest;
}

// Motor: about a second to reach speed; a stopped platter coasts for about two.
export const spin = (speed, playing, dt, pitch = 1) => {
  const target = playing ? PLAY_SPEED * pitch : 0;
  return speed + (target - speed) * (1 - Math.exp(-dt * (playing ? 3.2 : 1.1)));
};

// One step of the cueing move: lift, swing, lower. `lift` runs from 0 (down) to 1 (up).
export function cue({ yaw, lift }, target, down, dt) {
  const away = target - yaw;
  const far = Math.abs(away) > 0.012;
  const up = far || !down;
  const nextLift = clamp(lift + (up ? 4.2 : -2.6) * dt, 0, 1);
  // The arm only swings while it is clear of the groove; small steps follow the groove itself.
  const travel = far ? (lift > 0.75 ? clamp(away * 5, -1.1, 1.1) * dt : 0) : away * Math.min(1, dt * 8);
  return { yaw: yaw + (Math.abs(travel) > Math.abs(away) ? away : travel), lift: nextLift };
}
