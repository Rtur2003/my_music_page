import {
  CanvasTexture, CircleGeometry, ExtrudeGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, Raycaster, Shape, SRGBColorSpace, Vector2, Vector3,
} from 'three';
import modelUrl from './models/crate.glb.gz?url';
import { catalogue, createStage, lightPool, loadModel, reflect } from './stage';
import { coverTexture, labelTexture } from './artwork';
import { grain } from './grain';
import { createSleeves } from './sleeves';
import { BACKWARD, createRack, ease, FLOOR, liftOf, thickness, uneven } from './crateMotion';
import { vinylMaterial } from './vinyl';

const MM = 0.01;
const SIDE = 3.15;
const DIVIDER = 1.4; // mm
const DRAG = 26; // pixels of pull per sleeve

// Camera: [eye, target, field of view], from first sight to browsing. One unit is 100 mm.
const SHOTS = {
  wide: {
    far: [[-7.6, 9.4, 17.2], [-2.3, 1.85, 0], 27],
    near: [[-6.2, 7.6, 15.4], [-2.22, 2.22, 0.1], 27],
  },
  tall: {
    far: [[-3.6, 7.6, 14.2], [0, 1.2, 0], 27],
    near: [[-2.7, 6.9, 12.6], [0, 1.72, 0], 27],
  },
};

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
        ctx.fillStyle = '#17171a';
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
  const profile = [...outline, ...outline.slice(0, -1).reverse().map(([r, y]) => [r, -y])].map(([r, y]) => new Vector2(r, y));
  const disc = new Mesh(new LatheGeometry(profile.reverse(), 160), vinyl.material);
  const label = new Mesh(new CircleGeometry(0.5, 72, 0, Math.PI * 2), new MeshPhysicalMaterial({ name: 'label', color: '#e9e8e4', roughness: 0.9, specularIntensity: 0.15 }));
  label.rotation.x = -Math.PI / 2;
  label.position.y = 0.0118;
  disc.castShadow = disc.receiveShadow = true;
  node.add(disc, label);
  return { node, vinyl, label: label.material };
}

// `releases`: newest first, each with { id, title, year, type, tracks }. `card`: the two lines
// in the brass frame. `cover(release, large)`: picture address. `describe(release)`: label text.
export async function createCrate(canvas, { releases, card, cover, describe, onPick, onPlay, onLost }) {
  const [model] = await Promise.all([
    loadModel(modelUrl),
    document.fonts?.load('700 84px Archivo', '0123456789').catch(() => {}),
  ]);
  const { materials } = catalogue(model);

  const stage = await createStage(canvas, {
    exposure: 1.3,
    onLost,
    onSight: (seen) => { if (!seen) release(); },
    update,
    softboxes: [
      [[-7, 11, -9], [12, 6], 7],
      [[10, 9, 3], [3, 9], 3, '#fff3e4'],
      [[-12, 5, 6], [2.4, 8], 2.6, '#e8f0ff'],
      [[1, 14, 3], [15, 9], 2.3],
      [[2, 7, 16], [16, 3], 2.6],
      [[3, -1.5, 15], [13, 3.4], 2.2], // lies in the brass and along the front board
      [[-2, -9, 8], [15, 10], 1.5], // the lit floor, seen in covers that lean forward
    ],
    key: { at: [-5.2, 11, 5.6], power: 2.5, reach: 4.2 },
  });
  const { scene, camera, sun } = stage;
  // Sleeves stand a few millimetres apart: a looser shadow keeps stripes off the covers.
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.0009;
  model.traverse((node) => {
    if (node.isMesh && ['stain', 'plyX', 'plyY'].includes(node.material.name)) grain(node.material, node.material.name);
  });
  reflect(scene, materials.brass, 1.7);
  reflect(scene, materials.stain, 0.6);

  const floor = lightPool({
    radius: 7.4, color: '#151518', at: [0, 0, 0], softness: 12,
    draw: (ctx) => ctx.fillRect(-1.78, -1.8, 3.56, 3.6),
  });
  scene.add(model, floor);

  const note = new Mesh(new PlaneGeometry(0.99, 0.37), new MeshStandardMaterial({
    roughness: 0.86,
    map: paint(990, 370, (ctx, w, h) => {
      ctx.fillStyle = '#e6e3da';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#17171a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '750 118px Archivo, sans-serif';
      ctx.fillText(card[0], w / 2, 176);
      ctx.font = '500 62px Archivo, sans-serif';
      ctx.fillText(card[1], w / 2, 278);
    }),
  }));
  note.position.set(0, 0.92, 1.776);
  note.receiveShadow = true;
  scene.add(note);

  // ---- What stands in the crate: sleeves in order of release, a card before each older year.
  const items = [];
  const itemOf = [];
  const years = [];
  const paper = new MeshStandardMaterial({ color: '#d9d6cd', roughness: 0.82 });
  releases.forEach((entry, i) => {
    if (i && entry.year && entry.year !== releases[i - 1].year) {
      const node = yearCard(String(entry.year), years.length % 3, paper);
      scene.add(node);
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
  const sleeves = createSleeves(releases.map((entry) => cover(entry, false)), blank);
  scene.add(sleeves.mesh);

  const disc = record();
  disc.node.visible = false;
  disc.node.matrixAutoUpdate = false;
  scene.add(disc.node);

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let chosen = 0;
  let scroll = 0;
  let scrollShown = 0;
  let slide = 0; // how far the record looks out of its sleeve, 0 to 1
  let slideSpeed = 0;
  let spinning = 0;
  let onDeck = -1; // the release whose record is on the turntable
  let hold = null;

  const frame = new Matrix4();
  const place = new Matrix4();
  const frames = items.map(() => new Matrix4());

  // ---- Laying everything out from the state of the rack.
  function lay() {
    const { lean, rise, bow, foot, size } = rack;
    items.forEach(({ node, sleeve, thick }, i) => {
      const up = rise[i] * MM;
      // A sleeve in the hand comes upright and turns a little towards the viewer.
      const drawn = ease(Math.min(rise[i] / liftOf(i), 1));
      const tilt = lean[i] + drawn * 0.085;
      const sin = Math.sin(tilt);
      const cos = Math.cos(tilt);
      const loose = 1 - drawn;
      const x = uneven(i) * 0.035 * loose;
      const y = FLOOR * MM + up * cos + (uneven(i, 2) + 1) * 0.004;
      const z = foot[i] * MM + up * sin + drawn * 0.1;
      const roll = uneven(i, 3) * 0.0045 * loose;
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
        above = below + (Math.sin(lean[i - 1]) - Math.sin(lean[i])) * SIDE;
      }
      sleeves.place(sleeve, frame, { thick: Math.min(thick, size[i] * 1.02) * MM, bow: bow[i] * MM, below: Math.max(below, 0), above: Math.max(above, 0), rise: up });
    });
    sleeves.commit();
    const at = itemOf[chosen];
    // The record leaves through the open side, straight along the sleeve.
    disc.node.visible = slide > 0.002;
    if (disc.node.visible) {
      place.makeTranslation(slide * 1.52, SIDE / 2, 0);
      disc.node.matrix.copy(frames[at]).multiply(place);
      place.makeRotationX(Math.PI / 2);
      disc.node.matrix.multiply(place);
      place.makeRotationY(-spinning - slide * 0.9);
      disc.node.matrix.multiply(place);
      disc.node.matrixWorldNeedsUpdate = true;
      disc.vinyl.setPlace(disc.node.matrix);
    }
    stage.refreshShadows();
  }

  function update(dt) {
    const was = rack.target;
    const moving = rack.step(dt);
    // The record looks out once its sleeve is up, unless it is on the deck.
    const goal = rack.shown && onDeck !== chosen && was === itemOf[chosen] ? 1 : 0;
    const pull = goal ? 6.5 : 15;
    slideSpeed += ((goal - slide) * pull * pull - 2 * pull * slideSpeed) * dt;
    slide = Math.max(0, slide + slideSpeed * dt);
    const sliding = Math.abs(goal - slide) > 0.002 || Math.abs(slideSpeed) > 0.01;
    if (moving || sliding) lay();

    let fading = false;
    for (const slot of [0, 1]) {
      const now = sleeves.sharpness(slot);
      if (now < 1 && sharp[slot] !== null) {
        sleeves.fade(slot, Math.min(1, now + dt * 5));
        fading = true;
      }
    }
    scrollShown += (scroll - scrollShown) * (still ? 1 : 1 - Math.exp(-dt * 7));
    aim();
    return moving || sliding || fading || hold !== null || Math.abs(scroll - scrollShown) > 0.0004;
  }

  function aim() {
    const wide = camera.aspect > 0.95;
    const { far, near } = wide ? SHOTS.wide : SHOTS.tall;
    const t = still ? 1 : ease(Math.min(Math.max(scrollShown, 0), 1));
    const mix = (k, axis) => far[k][axis] + (near[k][axis] - far[k][axis]) * t;
    const eye = new Vector3(mix(0, 0), mix(0, 1), mix(0, 2));
    const target = new Vector3(mix(1, 0), mix(1, 1), mix(1, 2));
    const fit = wide ? Math.max(1, 1.6 / camera.aspect) : Math.max(1, 0.62 / camera.aspect);
    eye.sub(target).multiplyScalar(fit).add(target);
    camera.position.copy(eye);
    camera.lookAt(target);
  }

  // ---- Full-size covers: the chosen sleeve and the one at the very front.
  const sharp = [null, null];
  async function sharpen(slot, i) {
    if (sharp[slot] === i) return;
    sharp[slot] = i;
    sleeves.sharpen(slot, -1, blank);
    const art = await coverTexture(cover(releases[i], true)).catch(() => null);
    if (!art || sharp[slot] !== i) return art?.dispose();
    sleeves.sharpen(slot, i, art);
    stage.invalidate();
    return undefined;
  }
  let printed = 0;
  async function print(i) {
    const turn = ++printed;
    const art = await labelTexture(describe(releases[i]));
    if (turn !== printed) return art.dispose();
    art.flipY = true;
    disc.label.map?.dispose();
    disc.label.map = art;
    disc.label.color.set('#ffffff');
    disc.label.needsUpdate = true;
    disc.vinyl.setTracks(releases[i].tracks);
    stage.invalidate();
    return undefined;
  }

  function seek(i, { quiet = false } = {}) {
    const next = Math.min(Math.max(i, 0), releases.length - 1);
    if (next === chosen) return;
    chosen = next;
    rack.seek(itemOf[next]);
    if (still) rack.finish();
    window.clearTimeout(settle);
    settle = window.setTimeout(() => {
      sharpen(0, chosen);
      print(chosen);
    }, hold ? 160 : 60);
    if (!quiet) onPick?.(next);
    stage.invalidate();
  }
  let settle = 0;

  // ---- Hands: pull along the crate to browse, tap a sleeve to choose it, tap the chosen one to play.
  const ray = new Raycaster();
  const pointer = new Vector2();
  const inverse = new Matrix4();
  const spot = new Vector3();
  const heading = new Vector3();
  function sleeveAt(event) {
    const box = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(pointer, camera);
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
      // The slice of a packed sleeve that can be seen is thin: allow a little above it.
      if (Math.abs(x) > SIDE / 2 || y < 0 || y > SIDE + 0.04) return;
      nearest = along;
      found = sleeve;
    });
    return found;
  }

  // The direction in which the crate runs towards the viewer, on the screen.
  function pullAxis() {
    const back = new Vector3(0, 3, -1.6).project(camera);
    const front = new Vector3(0, 3, 1.6).project(camera);
    const axis = new Vector2((front.x - back.x) * camera.aspect, back.y - front.y);
    return axis.normalize();
  }
  const down = (event) => {
    if (event.button !== 0 || hold) return;
    const over = sleeveAt(event);
    if (over < 0) return;
    const touch = event.pointerType !== 'mouse';
    canvas.setPointerCapture(event.pointerId);
    hold = { id: event.pointerId, x: event.clientX, y: event.clientY, from: chosen, over, moved: 0, since: performance.now(), axis: touch ? new Vector2(-1, 0) : pullAxis(), last: 0, speed: 0, at: performance.now(), pending: touch };
    canvas.style.cursor = 'grabbing';
  };
  const move = (event) => {
    if (!hold) {
      if (event.pointerType === 'mouse') canvas.style.cursor = sleeveAt(event) >= 0 ? 'grab' : '';
      return;
    }
    if (event.pointerId !== hold.id) return;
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
  };
  const up = (event) => {
    if (!hold || event.pointerId !== hold.id) return;
    const { moved, since, over, from, last, speed, at } = hold;
    hold = null;
    canvas.style.cursor = '';
    if (moved < 6 && performance.now() - since < 500) {
      if (over === chosen) onPlay?.(chosen);
      else seek(over);
    } else if (moved >= 6) {
      // A flick runs on through a few more sleeves.
      const thrown = performance.now() - at < 60 ? speed * 0.16 : 0;
      seek(from + Math.round(last + Math.min(Math.max(thrown, -14), 14)));
    }
    stage.invalidate();
  };
  function release() {
    hold = null;
    canvas.style.cursor = '';
  }
  const grip = (event) => {
    if (hold && !hold.pending && event.cancelable) event.preventDefault();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('touchmove', grip, { passive: false });

  rack.finish();
  slide = 1;
  lay();
  aim();
  const order = releases.map((_, i) => i).sort((a, b) => Math.abs(a - chosen) - Math.abs(b - chosen));

  return {
    seek,
    get chosen() { return chosen; },
    // The record that is on the turntable is not in its sleeve.
    setOnDeck(i) {
      if (i === onDeck) return;
      onDeck = i;
      stage.invalidate();
    },
    scrollTo(progress) {
      scroll = progress;
      stage.invalidate();
    },
    async ready() {
      await Promise.all([sleeves.load(order.slice(0, 24), stage.invalidate), sharpen(0, chosen), print(chosen)]);
      await stage.ready();
      sleeves.load(order.slice(24), stage.invalidate);
    },
    rack,
    stage,
    dispose() {
      window.clearTimeout(settle);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', release);
      canvas.removeEventListener('touchmove', grip);
      sleeves.dispose();
      blank.dispose();
      stage.dispose();
    },
  };
}
