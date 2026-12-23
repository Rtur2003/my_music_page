// How a hand goes through a record crate, free of three.js. Millimetres, radians, seconds.
// Sleeves are numbered from the front. Each stands on the crate floor and turns about its
// lower edge: positive lean falls towards the viewer, negative rests against the back.
// The first five numbers match models/crate.py.
export const INNER_DEPTH = 330;
export const FLOOR = 32;
export const FRONT = 138; // front and back board, measured from the crate floor
export const BACK = 236;
export const SLEEVE = 315;

export const FORWARD = (25 * Math.PI) / 180;
export const BACKWARD = (8.5 * Math.PI) / 180;
// How far the chosen sleeve is drawn up: enough to read it over the pack in front, with its foot
// still in the crate. Further back it already stands higher in the picture.
export const LIFT = 164;
export const LIFT_FIRST = 84;

const STEP = 1 / 240;
const GRAVITY = (1.5 * 9810) / SLEEVE; // a board turning about its lower edge
const HAND = 34; // angular push of a fingertip, until the sleeve falls by itself
const PASS = 84; // a sleeve in the hand may turn once it is this far down
const LOOSE = 6; // sleeves next to the opening stand a little apart
const SETTLE = 0.03; // the hand waits this long before it draws a sleeve up

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
export const ease = (t) => t * t * (3 - 2 * t);

// One disc is about 3 mm in its sleeve. Ten tracks and more need two discs.
export const thickness = (tracks = 1) => (tracks >= 10 ? 5.8 : 3 + Math.min(tracks - 1, 8) * 0.12);

// Always the same small irregularities for the same place in the crate.
export const uneven = (index, salt = 1) => {
  const wave = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return (wave - Math.floor(wave)) * 2 - 1;
};

export const liftOf = (index) => (index === 0 ? LIFT_FIRST : Math.max(LIFT - index * 0.7, 116));

export function createRack(thick) {
  const count = thick.length;
  const room = INNER_DEPTH - FRONT * Math.tan(FORWARD) - BACK * Math.tan(BACKWARD) - 26;
  const packed = thick.reduce((sum, value) => sum + value, 0) / Math.cos(FORWARD);
  // A fuller crate packs tighter instead of overflowing.
  const squeeze = Math.min(1, room / packed);
  const size = thick.map((value) => value * squeeze);

  // Where the lower edge stands in the front pack and in the back pack.
  const frontAt = new Float32Array(count);
  const backAt = new Float32Array(count);
  let z = INNER_DEPTH / 2 - FRONT * Math.tan(FORWARD) - 2;
  for (let i = 0; i < count; i++) {
    const deep = size[i] / Math.cos(FORWARD);
    frontAt[i] = z - deep / 2;
    z -= deep;
  }
  z = -INNER_DEPTH / 2 + BACK * Math.tan(BACKWARD) + 2;
  for (let i = count - 1; i >= 0; i--) {
    const deep = size[i] / Math.cos(BACKWARD);
    backAt[i] = z + deep / 2;
    z += deep;
  }

  const lean = new Float32Array(count).fill(-BACKWARD);
  const speed = new Float32Array(count);
  const rise = new Float32Array(count);
  const climb = new Float32Array(count);
  const bow = new Float32Array(count);
  const resting = new Uint8Array(count).fill(1); // has arrived on its side
  const foot = Float32Array.from(backAt);
  let flipped = 0; // sleeves that the hand has sent to the front
  let target = 0;
  let waited = 0;
  let pause = 0;
  let rest = 0;
  let spare = 0;
  // Two discs in a sleeve are slower in the hand than one.
  const heavy = thick.map((value) => 1 - 0.17 * clamp((value - 3) / 2.8, 0, 1));
  const sway = { front: 0, frontSpeed: 0, back: 0, backSpeed: 0 };

  const slack = (distance) => 0.0004 + (distance < LOOSE ? 0.0075 * (1 - distance / LOOSE) ** 2 : 0);

  function turn(i, dt) {
    const front = i < flipped;
    const goal = front ? 1 : -1;
    // The next sleeve on that side, or the board, is as far as it can go.
    const beside = front ? i - 1 : i + 1;
    const open = front ? beside >= 0 : beside < count;
    const wall = front ? FORWARD + sway.front : -BACKWARD + sway.back;
    const gap = slack(front ? flipped - 1 - i : i - flipped);
    const limit = open ? lean[beside] - goal * gap : wall;
    const clearance = (limit - lean[i]) * goal;
    const past = lean[i] * goal > 0.05;
    let push = past ? 0 : goal * HAND;
    push += GRAVITY * Math.sin(lean[i]);
    // Air has to leave between two sleeves: they never clap, they settle.
    const drag = 1.1 + 0.3 / (Math.max(clearance, 0) + 0.008);
    const before = speed[i];
    const from = lean[i];
    speed[i] = (speed[i] + push * dt) / (1 + drag * dt);
    lean[i] += speed[i] * dt;
    if ((limit - lean[i]) * goal <= 0) {
      // A sleeve in hand waits for a slower one ahead; it is never pushed back by it.
      const waits = !resting[i] && (limit - from) * goal < 0;
      lean[i] = waits ? from : limit;
      // The pack takes the knock of one that arrives.
      if (!waits && !resting[i]) {
        sway[front ? 'frontSpeed' : 'backSpeed'] += clamp(speed[i], -2, 2) * 0.13;
        resting[i] = 1;
      }
      speed[i] = 0;
    }
    // Card gives way a little: it trails behind a push and sags when it leans.
    const flex = clamp(-(speed[i] - before) / dt * 0.035, -3.2, 3.2) - Math.sin(lean[i]) * 1.6;
    bow[i] += (flex - bow[i]) * Math.min(1, dt * 22);
    const share = ease(clamp((lean[i] + BACKWARD) / (FORWARD + BACKWARD), 0, 1));
    foot[i] = backAt[i] + (frontAt[i] - backAt[i]) * share;
    return Math.abs(speed[i]) > 0.004 || Math.abs(flex - bow[i]) > 0.02;
  }

  function draw(i, dt) {
    const chosen = i === target && flipped === target && rest > SETTLE;
    let goal = chosen ? liftOf(i) : 0;
    // Friction carries the sleeve behind a few millimetres along.
    if (i === target + 1 && climb[target] > 40) goal = Math.min(7, climb[target] * 0.012);
    // The hand takes hold first and draws then; letting go is quicker.
    const pull = heavy[i] * (goal > rise[i] ? 13.5 * ease(clamp((rest - SETTLE) / 0.18, 0.08, 1)) : 18);
    climb[i] += ((goal - rise[i]) * pull * pull - 2 * pull * climb[i]) * dt;
    rise[i] = Math.max(0, rise[i] + climb[i] * dt);
    if (rise[i] === 0 && climb[i] < 0) climb[i] = 0;
    return Math.abs(goal - rise[i]) > 0.3 || Math.abs(climb[i]) > 2;
  }

  function tick(dt) {
    let moving = false;
    for (const side of ['front', 'back']) {
      const at = `${side}Speed`;
      sway[at] += (-sway[side] * 900 - sway[at] * 22) * dt;
      sway[side] = clamp(sway[side] + sway[at] * dt, -0.013, 0.013);
      if (Math.abs(sway[at]) > 0.002 || Math.abs(sway[side]) > 0.0002) moving = true;
    }
    if (flipped !== target) {
      rest = 0;
      waited += dt;
      const held = flipped < target ? flipped : flipped - 1;
      const inHand = Math.max(rise[held] ?? 0, rise[flipped] ?? 0);
      while (waited >= pause && flipped !== target && inHand < PASS) {
        waited -= pause;
        const step = Math.sign(target - flipped);
        resting[step > 0 ? flipped : flipped - 1] = 0;
        // The ones behind are dragged along a little before they fall back.
        if (step > 0) sway.backSpeed += 0.26;
        flipped += step;
      }
      if (inHand >= PASS) waited = Math.min(waited, pause);
      moving = true;
    }
    for (let i = 0; i < flipped; i++) moving = turn(i, dt) || moving;
    for (let i = count - 1; i >= flipped; i--) moving = turn(i, dt) || moving;
    // Whoever changes direction half way takes the ones in between along.
    for (let i = 1; i < count; i++) if (lean[i] > lean[i - 1]) lean[i] = lean[i - 1];
    if (flipped === target) {
      const quiet = Math.abs(speed[target]) < 0.05 && Math.abs(lean[target] + BACKWARD) < 0.06;
      if (quiet && rest < 1) {
        rest += dt;
        moving = true;
      }
    }
    for (let i = 0; i < count; i++) moving = draw(i, dt) || moving;
    return moving;
  }

  const rack = {
    count, lean, rise, bow, foot, size,
    get target() { return target; },
    get flipped() { return flipped; },
    // True once the chosen sleeve is nearly up: the record may follow.
    get shown() { return flipped === target && rise[target] > liftOf(target) * 0.72; },
    seek(index) {
      const next = clamp(Math.round(index), 0, count - 1);
      if (next === target) return false;
      target = next;
      // One by one nearby, a running hand when there is far to go.
      pause = clamp(0.62 / Math.abs(target - flipped), 0.008, 0.09);
      waited = pause;
      return true;
    },
    // Returns true while anything still moves.
    step(dt) {
      spare = Math.min(spare + dt, 0.1);
      let moving = false;
      let ran = false;
      while (spare >= STEP) {
        spare -= STEP;
        moving = tick(STEP);
        ran = true;
      }
      return moving || !ran;
    },
    // Straight to the end: the first picture, and visitors who asked for less motion.
    finish(limit = 6) {
      for (let t = 0; t < limit; t += STEP) if (!tick(STEP)) return;
    },
  };
  return rack;
}
