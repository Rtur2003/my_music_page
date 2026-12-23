import { Vector3 } from 'three';
import * as engine from '../player/engine';
import { createStage } from './stage';
import { createDeck, loadDeck } from './deck';
import { createCrate, CRATE_AT, loadCrate } from './crate';
import { createTable } from './table';
import { ease } from './crateMotion';

// One room for the first two scenes of the page: the turntable, and the record crate beside it on
// the same table. The camera goes from one to the other, and records do as well.
const TABLE = -0.88; // where the feet of the turntable end
const [CRATE_X, , CRATE_Z] = CRATE_AT;
const GRASP = 0.17; // seconds a hand needs to take hold of the record once the arm is out of its way
const WHOLE = 0.68; // from here on the picture holds all of the crate: time for the sleeve to go over
const FLOWN = 0.35; // from here on, the way to the crate shows it well enough to see a record leave

// The light over the turntable, and the one over the crate: a looser shadow there keeps
// stripes off the covers, which stand a few millimetres apart.
const SUN = {
  deck: { at: [-5, 9, -4.5], target: [0, 0, 0], power: 2.2, reach: 5.2, bias: -0.0004, normalBias: 0.012, radius: 5 },
  crate: { at: [-7.9, 10, 7], target: [-2.7, -1, 1.4], power: 2.5, reach: 6.6, bias: -0.0009, normalBias: 0.035, radius: 11 },
};

const mix = (a, b, t) => a + (b - a) * t;
const shot = () => ({ eye: new Vector3(), target: new Vector3(), fov: 30, lift: 0 });

export async function createRoom(canvas, { onLost, ...hands }) {
  let deck = null;
  let crate = null;
  let seen = true;
  let held = null; // the part in the visitor's hand: { part, id }
  let change = null; // the record change under way: { i }, with what was asked for since
  const [parts, stage] = await Promise.all([loadDeck(), createStage(canvas, {
    exposure: 1.32,
    onLost,
    onSight,
    update,
    softboxes: [
      [[-7, 11, -9], [12, 6], 8],
      [[10, 9, 3], [3, 9], 3.4, '#fff3e4'],
      [[-12, 5, 6], [2.4, 8], 2.6, '#e8f0ff'],
      [[1, 14, 3], [15, 9], 2.3],
      [[3, 6, 16], [16, 2.6], 3.4],
      [[-11, 3, 10], [9, 3.4], 1.6],
      [[3, -1.5, 15], [13, 3.4], 2.2], // lies in the brass and along the front board of the crate
      [[-2, -9, 8], [15, 10], 2], // the lit table, seen in covers that lean forward
    ],
    key: SUN.deck,
  })]);
  const { scene, camera, sun } = stage;
  deck = createDeck(stage, canvas, parts, hands);

  const table = createTable(TABLE, [
    { at: [0.4, -0.3], reach: 6.2, foot: [-2.06, -1.32, 2.39, 2.12] },
    { at: [CRATE_X, CRATE_Z], reach: 6.8, foot: [CRATE_X - 1.78, CRATE_Z - 1.8, CRATE_X + 1.78, CRATE_Z + 1.8] },
  ], [-1.62, -2.95, 1.53, -2.36]);
  scene.add(table.mesh);

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let way = 0; // from the close-up of the needle (0) to the crate (1)
  let wayShown = 0;
  let near = 0; // how close the camera is to the needle, at the end of the first scene
  let aside = 0; // the camera turned from the crate to the turntable
  let atEnd = false;
  let lit = -1;
  let gone = false;

  function onSight(now) {
    seen = now;
    if (now) return deck?.catchUp();
    release();
    settle();
    return deck?.idle();
  }

  // ---- The camera's way: straight for what it looks at, round for where it stands.
  const [here, there] = [shot(), shot()];
  const from = new Vector3();
  const to = new Vector3();
  function look() {
    deck.frame(here);
    const t = atEnd || !crate ? 0 : ease(wayShown);
    if (t > 0) {
      crate.frame(there, ease(aside));
      const far = from.subVectors(here.eye, here.target).length();
      const further = to.subVectors(there.eye, there.target).length();
      // Back first, then across: the crate would fill the picture otherwise.
      const reach = far * (further / far) ** (1 - (1 - t) ** 1.7);
      from.divideScalar(far).lerp(to.divideScalar(further), t).normalize();
      here.target.lerp(there.target, t);
      here.eye.copy(here.target).addScaledVector(from, reach);
      // Over the front corner of the crate, not through it.
      here.eye.y += Math.sin(t * Math.PI) * 0.9;
      here.fov = mix(here.fov, there.fov, t);
      here.lift = mix(here.lift, there.lift, t);
    }
    camera.position.copy(here.eye);
    camera.lookAt(here.target);
    if (here.lift) camera.setViewOffset(canvas.clientWidth, canvas.clientHeight, 0, here.lift * canvas.clientHeight, canvas.clientWidth, canvas.clientHeight);
    else if (camera.view?.enabled) camera.clearViewOffset();
    if (camera.fov !== here.fov) {
      camera.fov = here.fov;
      camera.updateProjectionMatrix();
    }
  }

  // The light goes along, and the crate is only there while it can come into the picture.
  function light() {
    const t = atEnd || !crate ? 0 : ease(wayShown);
    if (crate) {
      crate.lend(deck.sleeve.there ? deck.sleeve : null, t < WHOLE ? 1 : 0);
      const on = !atEnd && (t > 0 || (crate.group.visible && deck.sleeve.there && crate.lent < 1));
      if (crate.group.visible !== on) crate.show(on);
      deck.takeSleeve(on);
    }
    // It has left the table as soon as it moves.
    table.stand(deck.sleeve.standing * Math.max(1 - 8 * (1 - (crate?.group.visible ? crate.lent : 1)), 0));
    if (Math.abs(t - lit) < 0.0005) return;
    lit = t;
    const [a, b] = [SUN.deck, SUN.crate];
    for (const axis of [0, 1, 2]) {
      sun.position.setComponent(axis, mix(a.at[axis], b.at[axis], t));
      sun.target.position.setComponent(axis, mix(a.target[axis], b.target[axis], t));
    }
    sun.intensity = mix(a.power, b.power, t);
    for (const key of ['bias', 'normalBias', 'radius']) sun.shadow[key] = mix(a[key], b[key], t);
    const reach = mix(a.reach, b.reach, t);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    sun.shadow.camera.updateProjectionMatrix();
    table.light(t);
    deck.setDistant(t);
    stage.refreshShadows();
  }

  function update(dt) {
    if (still) wayShown = Math.round(way);
    else wayShown += (way - wayShown) * (1 - Math.exp(-dt * 9));
    if (Math.abs(way - wayShown) < 0.0004) wayShown = way;
    const turned = change || engine.status().playing ? 1 : 0;
    aside += Math.sign(turned - aside) * Math.min(Math.abs(turned - aside), still ? 1 : dt / 1.1);
    light();
    const moving = [deck.update(dt), crate?.update(dt), !still && wayShown !== way, aside !== turned];
    if (change && !change.cleared && crate.asks && deck.isClear) change.free = (change.free ?? 0) + dt;
    if (change?.free > GRASP && !change.cleared) {
      change.cleared = true;
      deck.lift();
      crate.takeBack();
    }
    look();
    return moving.some(Boolean);
  }

  // ---- Changing the record. The arm goes to its rest, the old record returns to its sleeve and
  // the new one comes over. What cannot be seen from here simply lies there.
  function visible() {
    return crate && seen && !still && !atEnd && !document.hidden && (wayShown > FLOWN || near > 0.6);
  }
  function put(i) {
    if (change) {
      change.next = i === change.i ? undefined : i;
      return true;
    }
    if (!visible() || i === crate.onDeck) return false;
    change = { i };
    deck.clear();
    crate.send(i, landed, wayShown < FLOWN);
    stage.invalidate();
    return true;
  }
  function landed() {
    const { next } = change;
    change = null;
    if (next !== undefined && put(next)) crate.stay();
    else deck.land();
    stage.refreshShadows();
  }
  // Nobody watches any more: straight to the last record asked for.
  function settle() {
    if (!change) return;
    const { i, next = i } = change;
    change = { i };
    crate.finish();
    change = null;
    crate.setOnDeck(next);
    deck.land();
  }

  // ---- Hands. Whatever is grabbed keeps the pointer until it lets go.
  function release() {
    if (!held) return;
    held.part.cancel();
    held = null;
  }
  const down = (event) => {
    if (event.button !== 0 || held) return;
    const touch = event.pointerType !== 'mouse';
    const part = wayShown > 0.5 && crate && !atEnd
      ? (crate.grab(event, false) && crate) || (deck.grab(event) && deck) || (touch && crate.grab(event, true) && crate)
      : deck.grab(event) && deck;
    if (!part) return;
    held = { part, id: event.pointerId };
    canvas.setPointerCapture(event.pointerId);
    if (!touch) canvas.style.cursor = canvas.style.cursor === 'grab' ? 'grabbing' : canvas.style.cursor;
    stage.invalidate();
  };
  const move = (event) => {
    if (held) {
      if (event.pointerId === held.id) held.part.drag(event);
    } else if (event.pointerType === 'mouse') {
      const browsing = wayShown > 0.5 && crate && !atEnd;
      canvas.style.cursor = (browsing && crate.hint(event)) || deck.hint(event);
    }
  };
  const up = (event) => {
    if (event.pointerId !== held?.id) return;
    const { part } = held;
    held = null;
    canvas.style.cursor = '';
    part.letGo(event);
  };
  const cancel = (event) => {
    if (event.pointerId === held?.id) release();
  };
  const leave = () => crate?.hint(null);
  const grip = (event) => {
    if (held?.part.grips && event.cancelable) event.preventDefault();
  };
  const signs = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel, pointerleave: leave };
  for (const [sign, listener] of Object.entries(signs)) canvas.addEventListener(sign, listener);
  canvas.addEventListener('touchmove', grip, { passive: false });
  const unsubscribe = engine.subscribe(stage.invalidate);

  look();
  return {
    stage,
    show: deck.show,
    raise: deck.raise,
    ready: stage.ready,
    put,
    get crate() { return crate; },
    // Release `i` is the one on the turntable, however it got there.
    setOnDeck(i) {
      if (!change) crate?.setOnDeck(i);
    },
    scrollTo(progress) {
      near = progress;
      deck.scrollTo(progress);
    },
    travelTo(share) {
      if (way === share) return;
      way = share;
      // Until the crate stands there, its section shows a flat sleeve.
      if (!crate) canvas.style.opacity = Math.max(1 - way * 2, 0);
      stage.invalidate();
    },
    setEnd(on, line) {
      atEnd = on;
      if (on) settle();
      return deck.setEnd(on, line);
    },
    // The crate may be renewed when the list of releases changes.
    // `now()` says which record is chosen and which one lies on the deck, or null: no longer wanted.
    async addCrate(options, now) {
      const next = createCrate(stage, canvas, await loadCrate(), deck, options);
      const place = () => {
        const at = now();
        if (!at || gone) return false;
        next.seek(at.chosen, { quiet: true, now: true });
        next.setOnDeck(at.onDeck);
        return true;
      };
      if (place()) await next.ready();
      if (!gone) await stage.ready();
      if (!place()) return next.dispose();
      if (!next.group.visible) stage.rehearse(next.group);
      settle();
      crate?.dispose();
      crate = next;
      canvas.style.opacity = '';
      lit = -1;
      stage.invalidate();
      return next;
    },
    dispose() {
      gone = true;
      unsubscribe();
      for (const [sign, listener] of Object.entries(signs)) canvas.removeEventListener(sign, listener);
      canvas.removeEventListener('touchmove', grip);
      crate?.dispose();
      stage.dispose();
    },
  };
}
