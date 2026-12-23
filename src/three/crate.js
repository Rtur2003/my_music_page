import {
  CanvasTexture, CircleGeometry, Euler, ExtrudeGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, Quaternion, Raycaster, Shape, SRGBColorSpace, Vector2, Vector3,
} from 'three';
import modelUrl from './models/crate.glb.gz?url';
import { catalogue, loadModel, reflect } from './stage';
import { coverTexture, labelTexture } from './artwork';
import { grain } from './grain';
import { ALONE, createSleeves } from './sleeves';
import { BACKWARD, createRack, ease, FLOOR, FORWARD, liftOf, thickness, uneven } from './crateMotion';
import { vinylMaterial } from './vinyl';

const MM = 0.01;
const SIDE = 3.15;
const DIVIDER = 1.4; // mm
const DRAG = 26; // pixels of pull per sleeve
const PEEK = 9; // mm that a packed sleeve comes up under the pointer
const MEET = 34; // mm that a sleeve comes up to take its record back
const PART = 0.27; // turn by which the sleeves behind it make room, and how much of it is its own
const OWN = 0.45;
const LOOK = 0.62; // how far the record of the chosen sleeve looks out
const CLEAR = 3.16; // where it has left its sleeve
const TRIP = [1.2, 1]; // seconds from the sleeve to the turntable: the first time, and after that
const RETURN = 1.2; // seconds from the turntable back into the crate
const HEAD_START = 0.62; // seconds by which the old record clears the turntable, so that the two never touch
const CROSSING = 1.15; // seconds in which the sleeve on show changes between deck and crate
const GATE = 3.35; // how far beside its place it comes in
const SLIDING = 0.42; // share of a trip in which the record leaves its sleeve
const UPRIGHT = 1.6; // turn of the studio in which upright lacquer looks black

const part = (t, a, b) => Math.min(Math.max((t - a) / (b - a), 0), 1);
// The upper edge of the side boards, which drop towards the front in one curve.
const board = (z) => 2.68 - 0.98 * ease(part(z, -0.78, 0.98));
// From beside the crate to over its place: on at the speed of the flight, and to a halt.
const inward = (t) => GATE * (1 - ease(t) - 0.6 * t * (1 - t) ** 2);

// Where the crate stands: on the same surface as the deck, in front of it to the left.
export const CRATE_AT = [-6, -0.88, 3];
// Camera, seen from the crate. Wide windows show crate and deck side by side. Upright ones have
// room for one: they turn to the deck (`aside`) while it matters, and keep the lower third for
// the caption, so the picture moves up by `lift`. Phones on their side: `low`.
const SHOTS = {
  wide: { eye: [-3.8, 10.6, 17.4], target: [0.05, 1.95, 0], fov: 28.3 },
  low: { eye: [-4.8, 10.6, 17.4], target: [-1.1, 1.95, 0], fov: 36, lift: 0.04 },
  tall: {
    eye: [-3.18, 10.56, 17.33], target: [0.24, 2.6, 0], fov: 42.4, lift: 0.18,
    aside: { eye: [-0.1, 13.9, 23.3], target: [3.95, 2.2, -1] },
  },
};

// The screen `tall` is made for, and what the page's head and the caption take of it, in pixels.
const [TALL, HEAD, CAPTION] = [844, 118, 345];

function paint(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// A stiff card with the year on its tab, a little taller than the sleeves.
function yearCard(year, place, paper) {
  const half = SIDE / 2;
  const [left, width, tall] = [-half + 0.12 + place * 0.98, 0.92, 0.27];
  const outline = new Shape();
  const top = SIDE + 0.03;
  outline.moveTo(-half, 0).lineTo(half, 0).lineTo(half, top - 0.05).quadraticCurveTo(half, top, half - 0.05, top);
  outline.lineTo(left + width + 0.05, top).quadraticCurveTo(left + width, top, left + width, top + 0.05);
  outline.lineTo(left + width, top + tall - 0.08).quadraticCurveTo(left + width, top + tall, left + width - 0.08, top + tall);
  outline.lineTo(left + 0.08, top + tall).quadraticCurveTo(left, top + tall, left, top + tall - 0.08);
  outline.lineTo(left, top + 0.05).quadraticCurveTo(left, top, left - 0.05, top);
  outline.lineTo(-half + 0.05, top).quadraticCurveTo(-half, top, -half, top - 0.05).closePath();
  const depth = DIVIDER * MM;
  const card = new Mesh(new ExtrudeGeometry(outline, { depth: depth * 0.6, bevelThickness: depth * 0.2, bevelSize: 0.004, bevelSegments: 2, curveSegments: 5 }), paper);
  card.position.z = -depth / 2;
  card.castShadow = card.receiveShadow = true;
  const print = new Mesh(
    new PlaneGeometry(width, tall),
    new MeshStandardMaterial({
      roughness: 0.85, transparent: true, polygonOffset: true, polygonOffsetFactor: -2,
      map: paint(460, 135, (ctx, w, h) => {
        ctx.fillStyle = '#e2dfd6';
        ctx.font = '700 84px Archivo, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(year, w / 2, h / 2 + 8);
      }),
    }),
  );
  print.position.set(left + width / 2, top + tall / 2, depth / 2 + 0.002);
  const node = new Group();
  node.add(card, print);
  node.matrixAutoUpdate = false;
  return node;
}

function record() {
  const node = new Group();
  const vinyl = vinylMaterial(new Matrix4());
  const outline = [[0.036, 0.011], [0.5, 0.011], [0.51, 0.0085], [0.6, 0.0085], [1.468, 0.0085], [1.488, 0.0125], [1.5, 0.011], [1.506, 0]];
  // No vinyl under the label: from across the room both would be at the same depth and mix.
  const top = [[0.496, 0.011], ...outline.slice(1)];
  const profile = [...top, ...outline.slice(0, -1).reverse().map(([r, y]) => [r, -y])].map(([r, y]) => new Vector2(r, y));
  const disc = new Mesh(new LatheGeometry(profile.reverse(), 160), vinyl.material);
  const label = new Mesh(new CircleGeometry(0.5, 72, 0, Math.PI * 2), new MeshPhysicalMaterial({ name: 'label', color: '#e9e8e4', roughness: 0.9, specularIntensity: 0.15 }));
  label.rotation.x = -Math.PI / 2;
  label.position.y = 0.0118;
  // Its shadow would lie on the floor as a loose oval, away from everything.
  disc.receiveShadow = true;
  node.add(disc, label);
  node.visible = false;
  node.matrixAutoUpdate = false;
  return { node, vinyl, label };
}

// `releases`: newest first, each with { id, title, year, type, tracks }. `card`: what the
// brass frame says. `cover(release, large)`: picture address. `describe(release)`: label text.
export const loadCrate = () => Promise.all([
  loadModel(modelUrl),
  document.fonts?.load('700 84px Archivo', '0123456789').catch(() => {}),
]);

// The record crate, a part of the room (room.js). `platter`: { top, turn } of the deck beside it.
export function createCrate(stage, canvas, [model], platter, { releases, card, cover, describe, onPick, onPlay }) {
  const { materials } = catalogue(model);
  const { scene, camera } = stage;
  const group = new Group();
  group.position.set(...CRATE_AT);
  group.visible = false;
  group.updateMatrixWorld();
  scene.add(group);

  model.traverse((node) => {
    if (node.isMesh && ['stain', 'plyX', 'plyY', 'brass'].includes(node.material.name)) grain(node.material, node.material.name, CRATE_AT);
  });
  reflect(scene, materials.brass, 1.7);
  reflect(scene, materials.stain, 0.6);

  group.add(model);

  const note = new Mesh(new PlaneGeometry(0.99, 0.37), new MeshStandardMaterial({
    roughness: 0.86,
    map: paint(990, 370, (ctx, w, h) => {
      ctx.fillStyle = '#dcd6c6';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = i % 2 ? 'rgb(255 252 240 / .16)' : 'rgb(96 82 58 / .1)';
        ctx.fillRect((uneven(i, 5) + 1) * w / 2, (uneven(i, 6) + 1) * h / 2, 2 + i % 9, 1.5);
      }
      ctx.fillStyle = '#17171a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 156px Archivo, sans-serif';
      ctx.fillText(card, w / 2, h / 2 + 12);
    }),
  }));
  note.position.set(0, 0.92, 1.776);
  note.receiveShadow = true;
  group.add(note);

  // ---- What stands in the crate: sleeves in order of release, a card before each older year.
  const items = [];
  const itemOf = [];
  const years = [];
  const paper = new MeshStandardMaterial({ color: '#2b2927', roughness: 0.88 });
  releases.forEach((entry, i) => {
    if (i && entry.year && entry.year !== releases[i - 1].year) {
      const node = yearCard(String(entry.year), years.length % 3, paper);
      group.add(node);
      years.push(node);
      items.push({ node, thick: DIVIDER });
    }
    itemOf.push(items.length);
    items.push({ sleeve: i, thick: thickness(entry.tracks) });
  });
  const rack = createRack(items.map(({ thick }) => thick));
  const blank = paint(2, 2, (ctx) => {
    ctx.fillStyle = '#262628';
    ctx.fillRect(0, 0, 2, 2);
  });
  const sleeves = createSleeves(releases.map((entry) => cover(entry, false)), blank, CRATE_AT[1]);
  releases.forEach((entry, i) => sleeves.wear(i, entry.title));
  group.add(sleeves.mesh);

  // Two records are enough: one is in or beside its sleeve while the other lies on the deck.
  // Upright they would mirror the panel behind the camera and turn grey. Turned, the studio
  // draws the two bright wedges that black lacquer shows.
  const discs = [record(), record()];
  let [disc, lent] = discs; // the one for the hand, and the one that lies on the deck
  for (const each of discs) {
    each.studio = reflect(scene, each.vinyl.material, 1.35).envMapRotation = new Euler(0, UPRIGHT, 0);
    scene.add(each.node);
  }

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let chosen = 0;
  let hold = null;
  let hovered = -1; // item under the pointer
  const peek = new Float32Array(items.length);
  let onDeck = 0; // the release whose record is on the turntable
  // The record to be seen beside its sleeve: whose it is, and how much of LOOK it looks out (0 to 1).
  let owner = 0;
  let slide = 1;
  let slideSpeed = 0;
  // Records under way: { i, t, disc, done } to the turntable, and { i, t, disc } back into the crate.
  let going = null;
  let coming = null;
  let home = -1; // item that takes a record back, and how far the pack has parted for it (0 to 1)
  let parted = 0;
  let trips = 0;
  let lying = false; // the hand's own record stands in for the one on the turntable
  let queued = null; // a sleeve asked for while the hand is still busy with a record

  // The sleeve of the record on the deck stands behind the deck, and comes over with the camera:
  // `out` is its place in the crate, `away` how far it still is from there (0 to 1).
  let host = null;
  let share = 0;
  let out = 0;
  let away = 0;

  const frame = new Matrix4();
  const spot = new Vector3();
  const place = new Matrix4();
  const place2 = new Matrix4();
  const frames = items.map(() => new Matrix4());

  // ---- Laying everything out from the state of the rack.
  const tilted = new Float32Array(items.length);
  function lay() {
    const { lean, rise, bow, foot, size } = rack;
    // Only the pack that has fallen forward has air behind it to give way into.
    lean.forEach((angle, i) => {
      const forward = Math.max((angle + BACKWARD) / (FORWARD + BACKWARD), 0);
      const share = i > home ? 1 : i === home ? OWN : 0;
      tilted[i] = angle - PART * share * ease(parted) * forward;
    });
    items.forEach(({ node, sleeve, thick }, i) => {
      const up = (rise[i] + peek[i]) * MM;
      // A sleeve in the hand leans on the pack behind and turns a little towards the viewer.
      const drawn = ease(Math.min(rise[i] / liftOf(i), 1));
      const tilt = tilted[i] + drawn * 0.02;
      const sin = Math.sin(tilt);
      const cos = Math.cos(tilt);
      const loose = 1 - drawn;
      const x = uneven(i) * 0.035 * loose;
      const y = FLOOR * MM + up * cos + (uneven(i, 2) + 1) * 0.008;
      const z = foot[i] * MM + up * sin + drawn * 0.1;
      const roll = uneven(i, 3) * 0.007 * loose;
      frame.makeRotationX(tilt);
      place.makeRotationZ(roll);
      frame.multiply(place);
      place.makeRotationY(-drawn * 0.1);
      frame.multiply(place);
      frame.setPosition(x, y, z);
      frames[i].copy(frame);
      if (node) {
        node.matrix.copy(frame);
        node.matrixWorldNeedsUpdate = true;
        return;
      }
      // Air in front of this sleeve: at the foot, and at the height of its upper edge.
      let [below, above] = [0.5, 9];
      if (i > 0) {
        below = (foot[i - 1] - foot[i] - (size[i] + size[i - 1]) / 2) * MM;
        above = below + (Math.sin(tilted[i - 1]) - Math.sin(tilted[i])) * SIDE;
        if (i - 1 === out) [below, above] = [below + away * 3, above + away * 3];
      }
      const body = { thick: Math.min(thick, size[i] * 1.02) * MM, bow: bow[i] * MM, below: Math.max(below, 0), above: Math.max(above, 0), rise: up };
      if (i === out && away > 0) comeOver(frame, body);
      sleeves.place(sleeve, frame, body);
    });
    sleeves.commit();
    carry();
    stage.refreshShadows();
  }

  // From behind the deck: up and round its corner to a place beside the crate, in over the side
  // board, no higher than it has to be, and down.
  function comeOver(slot, body) {
    const way = 1 - away;
    const flight = Math.min(way / 0.55, 1);
    const { elements } = slot;
    const height = Math.max((board(elements[14]) + 0.1 - elements[13]) / elements[5], 0) * (1 - ease(part(way, 0.8, 1)));
    slot.multiply(place.makeTranslation(inward(part(way, 0.55, 0.83)), height, 0));
    if (flight < 1) {
      above.set(1.2, 0.2, 0).applyMatrix4(slot);
      slot.decompose(end, turned, spot);
      host.stand.decompose(from, level, spot);
      from.sub(group.position);
      over.copy(from).add(spot.set(-2.2, 2.3, 0.3));
      slot.compose(arc(from, over, above, end, flight * flight * (2 - flight)), level.slerp(turned, ease(flight)), one);
    }
    const alone = Math.min(away * 4, 1);
    body.thick += (host.thick - body.thick) * alone;
    body.bow *= 1 - alone;
    body.below += alone * 9;
    body.above += alone * 9;
    body.rise = Math.max(body.rise + height, ALONE * alone);
  }
  function follow(dt) {
    const item = itemOf[onDeck];
    const goal = host && out === item ? share : 0;
    const before = away;
    if (!group.visible || still) away = goal;
    else away += Math.sign(goal - away) * Math.min(Math.abs(goal - away), dt / CROSSING);
    if (away === 0) out = item;
    return away !== before || away !== goal;
  }

  // ---- Records on their way. Out through the open side of the sleeve, over in an arc, level on
  // the way, down onto the spindle. The way back ends in the top of the sleeve: from the side of
  // the deck, round the corner of the opening, so that the cover behind it stays in sight.
  const from = new Vector3();
  const over = new Vector3();
  const above = new Vector3();
  const end = new Vector3();
  const turned = new Quaternion();
  const level = new Quaternion();
  const upAxis = new Vector3(0, 1, 0);
  const one = new Vector3(1, 1, 1);
  const start = new Matrix4(); // the sleeve that the travelling record came out of
  const arc = (a, b, c, d, t) => {
    const s = 1 - t;
    return a.multiplyScalar(s * s * s).addScaledVector(b, 3 * s * s * t).addScaledVector(c, 3 * s * t * t).addScaledVector(d, t * t * t);
  };
  const RADIUS = 1.5;
  // How far to the side the record may be while its lower edge is `deep` in the opening.
  const beside = (deep) => {
    const half = Math.sqrt(Math.max(2 * RADIUS * Math.min(deep, RADIUS) - Math.min(deep, RADIUS) ** 2, 0));
    return Math.min((SIDE / 2 - half) * 0.94, 1.3);
  };
  // In the plane of its sleeve: `out` to the open side, `up` out of the top.
  function inSleeve(matrix, sleeve, out, up) {
    matrix.copy(sleeve).multiply(place.makeTranslation(out, SIDE / 2 + up, up ? -0.012 - 0.04 * parted : 0));
    return matrix.multiply(place.makeRotationX(Math.PI / 2)).multiply(place.makeRotationY(-out * 0.6)); // it rolls
  }
  const onPlatter = () => {
    end.set(0, platter.top - 0.0125, 0);
    level.setFromAxisAngle(upAxis, platter.turn);
  };
  function pose({ node, vinyl, label, studio }, sleeve, mouth, flat, upwards) {
    node.visible = true;
    node.matrixWorldNeedsUpdate = true;
    vinyl.setPlace(node.matrix);
    vinyl.setMouth(sleeve, mouth, upwards);
    label.visible = mouth < 0.52;
    studio.y = UPRIGHT * (1 - flat);
    // Half way over it would face the light above: less of it, or the lacquer turns grey.
    const loose = Math.sin(flat * Math.PI);
    // Going in from above it leans towards the lit table, which would do the same.
    vinyl.material.envMapIntensity = 1.35 - 0.35 * flat - 0.8 * loose - (upwards ? 0.55 * (1 - flat) : 0);
    vinyl.setLoose(Math.min(loose * 3, 1));
  }
  function carry() {
    disc.node.visible = lent.node.visible = false;
    if (going?.t > 0) {
      const { matrix } = going.disc.node;
      if (going.t < SLIDING) start.multiplyMatrices(group.matrixWorld, frames[itemOf[going.i]]);
      const out = slide * LOOK + (CLEAR - slide * LOOK) * ease(Math.min(going.t / SLIDING, 1));
      inSleeve(matrix, start, out, 0);
      const off = Math.min(Math.max((going.t - SLIDING * 0.8) / (1 - SLIDING * 0.8), 0), 1);
      const flat = ease(Math.min(off * 1.2, 1));
      if (off > 0) {
        onPlatter();
        matrix.decompose(from, turned, spot);
        over.copy(from).add(spot.set(0.7, 1.1, 0));
        above.copy(end).add(spot.set(0, 1.35, 0.2));
        matrix.compose(arc(from, over, above, end, ease(off)), turned.slerp(level, flat), one);
      }
      pose(going.disc, start, SIDE / 2 - out - off * 4, flat);
    } else if (owner !== onDeck && slide > 0.002 && group.visible) {
      const sleeve = place2.multiplyMatrices(group.matrixWorld, frames[itemOf[owner]]);
      const out = slide * LOOK;
      inSleeve(disc.node.matrix, sleeve, out, 0);
      pose(disc, sleeve, SIDE / 2 - out, 0);
    }
    if (lying) {
      onPlatter();
      lent.node.matrix.compose(end, level, one);
      pose(lent, place2.identity(), -9, 1);
    }
    if (coming) {
      const { matrix } = coming.disc.node;
      const sleeve = place2.multiplyMatrices(group.matrixWorld, frames[itemOf[coming.i]]);
      const { t, behind } = coming;
      let [aside, height, lift] = [0, 0, 1];
      if (behind) {
        // The chosen cover hides its sleeve: in from the side, as low as the board allows.
        const { elements } = frames[itemOf[coming.i]];
        height = ((board(elements[14]) + 0.08 + RADIUS - elements[13]) / elements[5] - SIDE / 2) * (1 - ease(part(t, 0.8, 1)));
        aside = inward(part(t, 0.52, 0.82));
        lift = part(t, 0, 0.52);
        lift *= lift * (2 - lift);
      } else {
        height = SIDE * (1 - part(t, 0.62, 0.98) ** 1.4);
        aside = beside(SIDE / 2 + RADIUS - height);
        lift = ease(part(t, 0, 0.7));
      }
      inSleeve(matrix, sleeve, aside, height);
      // A heavy disc: it comes off flat, and swings upright on the way.
      const free = ease(part(lift, 0.08, 1));
      if (lift < 1) {
        matrix.decompose(above, turned, spot);
        onPlatter();
        from.copy(end);
        over.copy(end).add(spot.set(-0.2, 1.15, 0));
        spot.copy(above).add(behind ? end.set(1.2, 0, 0) : end.set(1.9, -0.5, 1.4));
        matrix.compose(arc(from, over, spot, above, lift), level.slerp(turned, free), one);
      }
      pose(coming.disc, sleeve, !behind && t > 0.62 ? SIDE / 2 - height : -9, 1 - free, true);
    }
  }

  // The chosen sleeve stays while its record leaves it, or while it hides one going in.
  const occupied = () => going?.t < SLIDING || Boolean(coming?.behind);
  function moveRecord(dt) {
    let moving = false;
    if (going) {
      const ready = !coming && owner === going.i && rack.shown && rack.target === itemOf[going.i];
      // Half out, it waits until the old record is off the turntable.
      const free = going.cleared && (!coming || coming.t * RETURN > going.lead);
      if (going.t > 0 ? free || going.t < SLIDING * 0.2 : ready) going.t = Math.min(1, going.t + dt * going.pace / TRIP[Math.min(trips, 1)]);
      if (going.t === 1) land();
      moving = true;
    }
    if (coming) {
      coming.t = Math.min(1, coming.t + dt / RETURN);
      if (coming.t === 1) coming = null;
      moving = true;
    }
    // The pack closes behind the record while it still slides in.
    const room = coming?.t > 0.16 && coming.t < 0.84 ? 1 : 0;
    if (parted !== room) {
      parted += Math.sign(room - parted) * Math.min(dt / (room ? 0.4 : 0.6), Math.abs(room - parted));
      moving = true;
    }
    if (queued !== null && !occupied()) {
      const next = queued;
      queued = null;
      turnTo(next);
    }
    if (going?.t > 0 || coming) return moving;
    if (owner !== chosen && (owner === onDeck || slide < 0.01)) {
      owner = chosen;
      slide = slideSpeed = 0;
      if (owner !== onDeck) print(disc, owner);
    }
    const goal = owner === chosen && rack.shown && rack.target === itemOf[chosen] ? 1 : 0;
    const pull = goal ? 11 : 24;
    slideSpeed += ((goal - slide) * pull * pull - 2 * pull * slideSpeed) * dt;
    slide = Math.max(0, slide + slideSpeed * dt);
    return moving || owner !== chosen || Math.abs(goal - slide) > 0.002 || Math.abs(slideSpeed) > 0.01;
  }
  function land() {
    const { i, done } = going;
    going = null;
    [disc, lent] = [lent, disc];
    onDeck = i;
    slide = slideSpeed = 0;
    trips++;
    if (lent.prints !== i) print(lent, i);
    sharpen(1, i);
    done();
  }

  function lookIn(dt) {
    let moving = false;
    for (let i = 0; i < peek.length; i++) {
      const goal = i === home && coming && home < rack.target ? MEET : i === hovered && !hold && i !== rack.target ? PEEK : 0;
      const left = goal - peek[i];
      if (Math.abs(left) < 0.05) {
        peek[i] = goal;
        continue;
      }
      peek[i] += left * (1 - Math.exp(-dt * (i === home ? 9 : 16)));
      moving = true;
    }
    return moving;
  }

  function update(dt) {
    const flipping = rack.step(dt);
    const travelling = moveRecord(dt);
    const peeking = lookIn(dt);
    const following = follow(dt);
    const moving = flipping || travelling || peeking || following;
    if (moving) lay();

    let fading = false;
    for (const slot of [0, 1]) {
      const now = sleeves.sharpness(slot);
      if (now < 1 && sharp[slot] !== null) {
        sleeves.fade(slot, Math.min(1, now + dt * 5));
        fading = true;
      }
    }
    return moving || fading || hold !== null;
  }

  // Where the camera wants to be to go through the crate; `aside` (0 to 1) turns to the deck.
  function frameShot(shot, aside) {
    const wide = camera.aspect > 0.95;
    const view = !wide ? SHOTS.tall : canvas.clientHeight > 520 ? SHOTS.wide : SHOTS.low;
    const { eye, target } = shot;
    eye.fromArray(view.eye);
    target.fromArray(view.target);
    if (view.aside) {
      eye.lerp(spot.fromArray(view.aside.eye), aside);
      target.lerp(spot.fromArray(view.aside.target), aside);
    }
    let fit = Math.max(1, (wide ? 1.6 : 0.4) / camera.aspect);
    shot.lift = view.lift ?? 0;
    // On a short phone the caption leaves less than its usual share of the screen: stand further
    // back, and aim at the middle of what is free.
    const height = canvas.clientHeight;
    if (!wide && height < TALL) {
      const free = (h) => (h - HEAD - CAPTION) / h;
      const middle = (h) => (h + HEAD - CAPTION) / h / 2;
      const back = free(TALL) / Math.max(free(height), 0.24);
      shot.lift += middle(TALL) - middle(height) - 0.05 * (1 - 1 / back);
      fit *= Math.max(back * (1 - 0.15 * aside), 1); // from there both fit in sooner
    }
    eye.sub(target).multiplyScalar(fit).add(target);
    eye.add(group.position);
    target.add(group.position);
    shot.fov = view.fov;
  }

  // ---- Full-size covers: the chosen sleeve and the one that comes over from the deck.
  const sharp = [null, null];
  const large = [null, null];
  async function sharpen(slot, i) {
    if (sharp[slot] === i) return;
    sharp[slot] = i;
    sleeves.sharpen(slot, -1, blank);
    large[slot]?.dispose();
    large[slot] = null;
    const art = await coverTexture(cover(releases[i], true)).catch(() => null);
    if (!art || sharp[slot] !== i) return art?.dispose();
    large[slot] = art;
    sleeves.sharpen(slot, i, art);
    stage.invalidate();
    return undefined;
  }
  async function print(on, i) {
    on.prints = i;
    const art = await labelTexture(describe(releases[i]), 512);
    if (on.prints !== i) return art.dispose();
    art.flipY = true;
    const { material } = on.label;
    material.map?.dispose();
    material.map = art;
    material.color.set('#ffffff');
    material.needsUpdate = true;
    on.vinyl.setTracks(releases[i].tracks);
    stage.invalidate();
    return undefined;
  }

  // `now`: without going through the crate, for a scene that nobody has seen yet.
  function seek(i, { quiet = false, now = false } = {}) {
    const next = Math.min(Math.max(i, 0), releases.length - 1);
    if (next === (queued ?? chosen)) return;
    if (occupied()) queued = next;
    else turnTo(next);
    if (still || now) rack.finish();
    if (now) slide = 0;
    window.clearTimeout(settle);
    settle = window.setTimeout(() => {
      sharpen(0, chosen);
    }, hold ? 160 : 60);
    if (!quiet) onPick?.(next);
    stage.invalidate();
  }
  function turnTo(next) {
    chosen = next;
    rack.seek(itemOf[next]);
  }
  let settle = 0;

  // ---- Hands: pull along the crate to browse, tap a sleeve to choose it, tap the chosen one to play.
  const ray = new Raycaster();
  const pointer = new Vector2();
  const inverse = new Matrix4();
  const heading = new Vector3();
  function itemAt(event) {
    const box = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(pointer, camera);
    ray.ray.origin.sub(group.position);
    let nearest = Infinity;
    let found = -1;
    items.forEach(({ sleeve }, i) => {
      if (sleeve === undefined) return;
      inverse.copy(frames[i]).invert();
      spot.copy(ray.ray.origin).applyMatrix4(inverse);
      heading.copy(ray.ray.direction).transformDirection(inverse);
      const along = -spot.z / heading.z;
      if (!(along > 0) || along > nearest) return;
      const x = spot.x + heading.x * along;
      const y = spot.y + heading.y * along;
      const onRecord = sleeve === owner && owner !== onDeck && !going && Math.hypot(x - slide * LOOK, y - SIDE / 2) < 1.5;
      // The slice of a packed sleeve that can be seen is thin: allow a little above it.
      if (!onRecord && (Math.abs(x) > SIDE / 2 || y < 0 || y > SIDE + 0.04)) return;
      nearest = along;
      found = i;
    });
    return found;
  }

  // The direction in which the crate runs towards the viewer, on the screen.
  function pullAxis() {
    const back = new Vector3(0, 3, -1.6).add(group.position).project(camera);
    const front = new Vector3(0, 3, 1.6).add(group.position).project(camera);
    const axis = new Vector2((front.x - back.x) * camera.aspect, back.y - front.y);
    return axis.normalize();
  }
  function hint(event) {
    const item = event ? itemAt(event) : -1;
    if (item !== hovered) {
      hovered = item;
      stage.invalidate();
    }
    return item < 0 ? '' : items[item].sleeve === chosen ? 'pointer' : 'grab';
  }
  // A finger may start beside the crate (`loose`); a mouse shows by its cursor where it can pull.
  function grab(event, loose) {
    const touch = event.pointerType !== 'mouse';
    const item = itemAt(event);
    if (item < 0 && !(loose && touch)) return false;
    hold = { x: event.clientX, y: event.clientY, from: chosen, over: items[item]?.sleeve, moved: 0, since: performance.now(), axis: touch ? new Vector2(1, 0) : pullAxis(), last: 0, speed: 0, at: performance.now(), pending: touch };
    return true;
  }
  function drag(event) {
    const [dx, dy] = [event.clientX - hold.x, event.clientY - hold.y];
    hold.moved = Math.max(hold.moved, Math.hypot(dx, dy));
    if (hold.pending) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      hold.pending = false;
    }
    if (hold.moved < 6) return;
    const pulled = (dx * hold.axis.x + dy * hold.axis.y) / DRAG;
    const now = performance.now();
    hold.speed += ((pulled - hold.last) / Math.max(now - hold.at, 1) * 1000 - hold.speed) * 0.35;
    hold.last = pulled;
    hold.at = now;
    seek(hold.from + Math.round(pulled));
  }
  function letGo() {
    if (!hold) return;
    const { moved, since, over, from: began, last, speed, at } = hold;
    hold = null;
    if (moved < 6 && performance.now() - since < 500) {
      if (over === chosen) onPlay?.(chosen);
      else if (over !== undefined) seek(over);
    } else if (moved >= 6) {
      // A flick runs on through a few more sleeves.
      const thrown = performance.now() - at < 60 ? speed * 0.16 : 0;
      seek(began + Math.round(last + Math.min(Math.max(thrown, -14), 14)));
    }
    stage.invalidate();
  }
  function cancel() { hold = null; }

  rack.finish();
  lay();

  return {
    group, update, frame: frameShot,
    show(on) {
      group.visible = on;
      lay();
    },
    // `sleeve`: the one behind the deck, or null while there is none; `share`: 1 it is there, 0 here.
    lend(sleeve, much) {
      host = sleeve;
      share = sleeve ? much : 0;
    },
    get lent() { return away; },
    seek, hint, grab, drag, letGo, cancel,
    get grips() { return Boolean(hold && !hold.pending); },
    get chosen() { return chosen; },
    get onDeck() { return onDeck; },
    // Another record is on the turntable without anybody having seen it change.
    setOnDeck(i) {
      if (going || i === onDeck) return;
      onDeck = i;
      if (!group.visible) out = itemOf[i];
      print(lent, i);
      sharpen(1, i);
      lay();
      stage.invalidate();
    },
    // The record of release `i` goes to the turntable; `done` when it lies there. It waits
    // beside its sleeve until takeBack() has lifted off the one before. Seen from the needle the
    // two only meet out of the picture: `close` lets them follow one another at once.
    send(i, done, close) {
      seek(i);
      if (close) rack.finish();
      going = { i, t: 0, disc, cleared: false, done, lead: close ? 0.12 : HEAD_START, pace: close ? 1.4 : 1 };
      stage.invalidate();
    },
    takeBack() {
      coming = { i: onDeck, t: 0, disc: lent, behind: onDeck > going.i };
      home = itemOf[onDeck];
      parted = 0;
      lying = false;
      going.cleared = true;
      lay(); // in this very frame: the turntable has just let go of it
    },
    // The next record is on its way out of the sleeve: time to clear the turntable.
    get asks() { return Boolean(going && !going.cleared && going.t > 0); },
    get busy() { return Boolean(going || coming); },
    // The record that has just come down goes back at once: the turntable never shows its own.
    stay() { lying = true; },
    // Nobody is watching any more: to the end at once.
    finish() {
      coming = null;
      lying = false;
      parted = 0;
      if (going) land();
      lay();
    },
    async ready() {
      const order = releases.map((_, i) => i).sort((a, b) => Math.abs(a - chosen) - Math.abs(b - chosen));
      const covers = sleeves.load(order.slice(0, 24), stage.invalidate);
      covers.then(() => sleeves.load(order.slice(24), stage.invalidate));
      // A slow picture server must not keep the crate away: grey sleeves fill in as they come.
      const patience = new Promise((resolve) => { window.setTimeout(resolve, 2500); });
      await Promise.race([Promise.all([covers, sharpen(0, chosen), sharpen(1, onDeck), print(lent, onDeck), chosen !== onDeck && print(disc, chosen)]), patience]);
    },
    rack,
    dispose() {
      window.clearTimeout(settle);
      for (const node of [group, disc.node, lent.node]) {
        node.removeFromParent();
        stage.discard(node);
      }
      for (const art of large) art?.dispose();
      sleeves.dispose();
      blank.dispose();
    },
  };
}
