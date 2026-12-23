import {
  Box3, Euler, Matrix4, MeshPhysicalMaterial, Plane, PointLight, Quaternion, Raycaster, SpotLight, Vector2, Vector3,
} from 'three';
import * as engine from '../player/engine';
import modelUrl from './models/turntable.glb.gz?url';
import shadeUrl from './models/turntable-ao.webp?url';
import { catalogue, loadModel, reflect, shade, smooth } from './stage';
import { coverTexture, etchTexture, labelTexture, shadeTexture } from './artwork';
import { ETCH, vinylMaterial } from './vinyl';
import { ALONE, createSleeves } from './sleeves';
import {
  bearing, cue, distanceToArm, overRecord, OUTER, PLAY_SPEED, progressForYaw, radiusForYaw, REST_YAW, spin, yawForProgress, yawForRadius, yawTowards,
} from './deckMotion';

const DEG = Math.PI / 180;
const RINGS = 34;
const TABLE = -0.88;
// Where the sleeve of the record stands: the middle of its lower edge. It leans on a rest that
// the deck hides from every shot.
const SLEEVE = { at: [-0.05, -0.704, -2.31], turn: [-0.2, 0.05, 0.012], thick: 0.045 };
const FADER = { x: 241.5, y: -72.5, reach: 48 };
const LEAD_IN = yawForRadius(OUTER + 1);
const RUN_OUT = yawForRadius(57);
const READABLE = 58; // degrees the record is turned at the end, so the etching clears the arm
const GRAB = 150; // a finger that rests this long means the deck, not the page

// Camera: [eye, target, field of view] per moment. One hundred millimetres is one unit.
const SHOTS = {
  wide: {
    rest: [[-1.13, 7.3, 9.28], [-1.86, 0.4, -0.66], 31.5],
    near: [[-1.95, 1.18, 3.98], [-0.74, -0.22, 0], 28.4],
    end: [[-1.9, 1.9, 1.66], [-0.26, 0.1, -0.34], 28.5],
  },
  tall: {
    rest: [[0.24, 11.5, 13.8], [0.5, 0.1, -0.2], 30],
    near: [[-1.4, 2.5, 5.7], [-0.44, -0.6, 0], 27.5],
    end: [[-2.05, 3.1, 2.1], [0.12, 0.1, -0.12], 27],
  },
};

export const loadDeck = () => Promise.all([loadModel(modelUrl), shadeTexture(shadeUrl)]);

// The turntable, a part of the room (room.js). Its spindle is the origin of the scene.
export function createDeck(stage, canvas, [model, contact], { onTap, onDrop, onPark, onBeat }) {
  const { nodes, materials } = catalogue(model);
  const { platter, record, arm, armPitch, startButton, lift, cueLever, faderKnob } = nodes;

  const vinylMesh = record.children.find((child) => child.material.name === 'vinyl');
  const labelMesh = record.children.find((child) => child.material.name === 'label');
  const dots = platter.children.find((child) => child.isInstancedMesh);
  const vinyl = vinylMaterial(vinylMesh.matrix);
  vinylMesh.material = vinyl.material;
  // Uncoated paper: next to no shine, or the print would fade when seen from low down.
  labelMesh.material = new MeshPhysicalMaterial({ name: 'label', color: '#e9e8e4', roughness: 0.9, specularIntensity: 0.15 });
  materials.chrome.roughness = 0.15;
  // Too small or too flat for a shadow to be seen, and a quarter of all triangles.
  model.traverse((node) => { if (node === dots || ['ink', 'inkDark'].includes(node.material?.name)) node.castShadow = false; });

  const { scene, camera } = stage;
  // Contact shading baked from above (models/turntable.py), on the parts that lie flat.
  shade(model, contact, { left: -1.8, right: 2.73, near: 1.77, far: -1.76 }, ['plinth', 'black', 'alu']);
  reflect(scene, materials.chrome, 2);
  // The nameplate on the headshell is brushed: it answers to more of the studio than a mirror would.
  Object.assign(reflect(scene, materials.gold, 1.5), { roughness: 0.38 }).emissive.set('#c08f3f');
  let plinth = null;
  model.traverse((node) => { if (node.material?.name === 'plinth') plinth = node.material; });
  reflect(scene, plinth, 1);
  scene.add(model);

  const sleeve = createSleeves([''], null, TABLE);
  const stand = new Matrix4();
  const tilt = new Quaternion().setFromEuler(new Euler(...SLEEVE.turn, 'YXZ'));
  const upright = new Vector3(0, 1, 0).applyQuaternion(tilt);
  const foot = new Vector3();
  const full = new Vector3(1, 1, 1);
  let cover = null;
  scene.add(sleeve.mesh);

  // Red means sound: the strobe wakes with the music, and so does the stylus lamp.
  const strobe = new PointLight('#ff4b2b', 0, 1.9, 1.7);
  strobe.position.set(-1.36, 0.16, 0.92);
  const lamp = new SpotLight('#ffe3b8', 0, 4, 0.5, 0.8, 1.4);
  lamp.position.set(0.84, 0.42, 1.72);
  lamp.target.position.set(0.8, 0.25, 0.9);
  scene.add(strobe, lamp, lamp.target);

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bands = new Float32Array(RINGS);
  const levels = new Float32Array(RINGS);
  const leverRest = cueLever.quaternion.clone();
  const lean = new Quaternion();
  const sideways = new Vector3(0, 0, 1);
  const stylus = new Vector3();
  let scroll = 0;
  let scrollShown = 0;
  let platterAngle = 0;
  let platterSpeed = 0;
  let recordAngle = 0;
  let recordSpeed = 0;
  let position = { yaw: REST_YAW, lift: 0 };
  let glow = 0;
  let live = 0;
  let beat = 0;
  let clock = 0;
  let pitch = 1;
  let press = 0;
  let hold = null; // { kind: 'record' | 'arm' | 'fader' | 'press', ... }
  let parked = false;
  let atEnd = false; // the closing view: the record has played out
  let raised = false; // its needle is lifted off
  let clearing = false; // the record is being changed: the arm waits over its rest
  let shaded = 0; // arm angle that the shadows were last drawn for
  let distant = 0; // how far the camera has gone over to the crate
  let taken = false; // the crate shows the sleeve
  let swap = 0; // the sleeve is drawn up out of the picture while another record is put on
  const held = (kind) => hold?.kind === kind && !hold.pending;

  // The motor keeps running while nobody watches: no spin-up on return, no bend in the music.
  function catchUp() {
    if (engine.status().playing) platterSpeed = recordSpeed = still ? 0 : PLAY_SPEED * pitch;
  }

  function update(dt) {
    clock += dt;
    const { loaded, playing, waiting, ended, time, duration } = engine.status();
    engine.readBands(bands);
    if (playing) parked = false;
    if (hold?.pending && performance.now() - hold.since > GRAB) hold.pending = false;

    // Motor and record. A held record slips on its mat while the platter keeps turning.
    platterSpeed = still ? 0 : spin(platterSpeed, playing, dt, pitch);
    platterAngle += platterSpeed * dt;
    if (held('record')) {
      const speed = hold.turned / Math.max(dt, 0.001);
      recordSpeed += (speed - recordSpeed) * 0.5;
      recordAngle += hold.turned;
      hold.turned = 0;
    } else {
      recordSpeed += (platterSpeed - recordSpeed) * (1 - Math.exp(-dt * 9));
      recordAngle += recordSpeed * dt;
    }
    if (playing && (held('record') || Math.abs(recordSpeed - platterSpeed) > 6)) engine.setRate(Math.max(recordSpeed, 0) / PLAY_SPEED);
    else if (playing) engine.setRate(pitch);
    platter.rotation.y = -platterAngle * DEG;
    record.rotation.y = -(recordAngle - platterAngle) * DEG;
    // The strobe flashes 100 times a second, so the row of 180 dots stands still at 33⅓.
    if (dots) dots.rotation.y = platterSpeed * (clock % 0.01) * DEG;

    // Tonearm: in hand, in the groove, or hovering over the lead-in as the page scrolls.
    const before = position;
    if (held('arm')) {
      position = { yaw: before.yaw + (hold.yaw - before.yaw) * Math.min(1, dt * 18), lift: Math.min(1, before.lift + dt * 6) };
    } else if (clearing) {
      position = cue(before, REST_YAW, false, dt * 1.25);
    } else if (loaded && !ended && !parked) {
      const goal = yawForProgress(time / duration);
      // The sound of a new record starts when the needle touches it, so the arm hurries.
      position = cue(before, goal, true, waiting ? dt * 1.6 : dt);
      if (waiting && position.lift < 0.1 && Math.abs(position.yaw - goal) < 0.01) engine.drop();
    } else if (atEnd && !parked) {
      position = cue(before, RUN_OUT, !raised, dt);
    } else {
      const reach = distant > 0.5 ? 0 : smooth(0.12, 0.62, scrollShown);
      position = cue(before, REST_YAW + (LEAD_IN - REST_YAW) * reach, reach < 0.02, dt);
    }
    const inGroove = position.lift < 0.05 && overRecord(position.yaw);
    const wobble = inGroove ? Math.sin(recordAngle * DEG) : 0;
    arm.rotation.y = position.yaw + wobble * 0.0007;
    armPitch.rotation.x = -position.lift * 0.056 + wobble * 0.0005;
    lift.position.y = position.lift * 0.012;
    cueLever.quaternion.copy(leverRest).multiply(lean.setFromAxisAngle(sideways, position.lift * 0.42));
    const armMoved = Math.abs(position.yaw - before.yaw) > 1e-5 || Math.abs(position.lift - before.lift) > 1e-4;
    // In the groove the arm creeps: a new shadow now and then will do.
    if (Math.abs(position.yaw - shaded) > 0.0015 || position.lift !== before.lift || press > 0.01) {
      shaded = position.yaw;
      stage.refreshShadows();
    }

    press += ((hold?.kind === 'press' ? 1 : 0) - press) * Math.min(1, dt * 24);
    startButton.position.y = -press * 0.012;

    // Light that belongs to sound.
    glow += ((playing ? 1 : 0) - glow) * Math.min(1, dt * 5);
    let peak = 0;
    for (let i = 0; i < RINGS; i++) {
      levels[i] = still ? 0 : Math.max(bands[i], levels[i] * 0.9);
      peak = Math.max(peak, levels[i]);
    }
    live = peak > 0.01 ? 1 : 0;
    // Text stands on the record in the closing view: the rings keep low there.
    vinyl.setBands(levels, atEnd ? live * 0.3 : live);
    const bass = (bands[0] + bands[1] + bands[2] + bands[3]) / 4;
    beat = still ? 0 : Math.max(bass * bass, beat * 0.86);
    onBeat?.(beat);
    strobe.intensity = glow * 1.5;
    const lit = Math.max(glow, smooth(0.4, 0.8, scrollShown) * 0.45);
    lamp.intensity = lit * 6;
    vinyl.setLamp(lit);
    materials.lens.emissiveIntensity = 0.12 + glow * 2.4;
    materials.led33.emissiveIntensity = glow * 3;
    materials.lamp.emissiveIntensity = lit * 3.2;
    // From low down its face mirrors the dark end of the studio.
    materials.gold.emissiveIntensity = atEnd ? 0.3 : 0;

    scrollShown += (scroll - scrollShown) * (still ? 1 : 1 - Math.exp(-dt * 9));
    const swapping = Number(clearing);
    swap += Math.sign(swapping - swap) * Math.min(dt / 0.5, Math.abs(swapping - swap));
    dressSleeve();
    // Bare metal goes dark as the camera leaves the angle of the big lamp. The eye would make up for it.
    plinth.envMapIntensity = 1 + 0.9 * closeness() * (1 - distant) + 1.8 * distant;
    const settling = Math.abs(scroll - scrollShown) > 0.0004 || swap !== swapping;
    return playing || hold !== null || settling || armMoved || live > 0 || glow > 0.004 && glow < 0.996
      || Math.abs(platterSpeed) > 0.4 || Math.abs(recordSpeed) > 0.4 || beat > 0.001 || press > 0.01;
  }

  function dressSleeve() {
    // Upright screens have no room beside the title for the sleeve; in the closing view
    // it would only show as a corner in the dark.
    sleeve.mesh.visible = !atEnd && !taken && camera.aspect > 0.95;
    // Up close the title stands in the caption: the sleeve sinks until its own is out of view.
    foot.set(...SLEEVE.at).addScaledVector(upright, smooth(0, 1, swap) * 3.4);
    foot.y -= closeness() * 0.62;
    stand.compose(foot, tilt, full);
    sleeve.place(0, stand, { thick: SLEEVE.thick, bow: 0, below: 9, above: 9, rise: ALONE });
    sleeve.commit();
  }
  const closeness = () => (still ? 0 : smooth(0.05, 0.92, scrollShown));
  // Where the camera wants to be for this part of the page: { eye, target, fov }.
  function frame(shot) {
    const { rest, near, end } = camera.aspect > 0.95 ? SHOTS.wide : SHOTS.tall;
    const { eye, target } = shot;
    shot.lift = 0;
    if (atEnd) {
      eye.fromArray(end[0]);
      target.fromArray(end[1]);
      shot.fov = end[2];
      return;
    }
    const t = closeness();
    // The close-up follows the stylus over the record. On its way to the rest it is let go.
    const { y } = arm.rotation;
    arm.rotation.y = Math.min(y, LEAD_IN);
    armPitch.updateWorldMatrix(true, false);
    stylus.set(0, -0.2, 2.3).applyMatrix4(armPitch.matrixWorld);
    arm.rotation.y = y;
    const mix = (i, k) => rest[i][k] * (1 - t) + (near[i][k] + [stylus.x, stylus.y, stylus.z][k]) * t;
    eye.set(mix(0, 0), mix(0, 1) + Math.sin(t * Math.PI) * 0.6, mix(0, 2));
    target.set(mix(1, 0), mix(1, 1), mix(1, 2));
    // Wide windows see more table, narrow ones step back so the deck still fits.
    const fit = camera.aspect > 0.95 ? Math.max(1, 1.62 / camera.aspect) : Math.max(1, 0.535 / camera.aspect);
    eye.sub(target).multiplyScalar(1 + (fit - 1) * (1 - t)).add(target);
    shot.fov = rest[2] + (near[2] - rest[2]) * t;
  }

  // ---- Hands on the deck. Everything reachable lies on one of two levels, the record or
  // the plinth, so two planes are enough; no need to test two hundred thousand triangles.
  const ray = new Raycaster();
  const recordLevel = new Plane(new Vector3(0, 1, 0), -0.24);
  const plinthLevel = new Plane(new Vector3(0, 1, 0), -0.03);
  const point = new Vector3();
  const pointer = new Vector2();
  const locate = (event) => {
    const box = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(pointer, camera);
    if (!ray.ray.intersectPlane(recordLevel, point)) return null;
    const spot = { x: point.x * 100, y: -point.z * 100 };
    ray.ray.intersectPlane(plinthLevel, point);
    return { ...spot, low: { x: point.x * 100, y: -point.z * 100 } };
  };
  const partAt = (spot, touch) => {
    if (!spot) return null;
    const { x, y, low } = spot;
    const slack = touch ? 10 : 0;
    if (distanceToArm(x, y, position.yaw) < 15 + slack) return 'arm';
    if (Math.abs(low.x + 148.5) < 24 + slack && Math.abs(low.y + 150.5) < 21 + slack) return 'press';
    if (Math.abs(low.x - FADER.x) < 15 + slack && Math.abs(low.y - FADER.y) < 62) return 'fader';
    if (Math.hypot(x, y) < 166) return 'record';
    return null;
  };
  const angleAt = ({ x, y }) => (Math.atan2(-y, x) * 180) / Math.PI;
  let fader = FADER.y;
  const setFader = (y) => {
    let share = Math.min(Math.max((y - FADER.y) / FADER.reach, -1), 1);
    if (Math.abs(share) < 0.06) share = 0; // the notch at zero
    fader = FADER.y + share * FADER.reach;
    pitch = 1 - share * 0.08;
    faderKnob.position.z = -fader / 100;
  };

  function grab(event) {
    const spot = locate(event);
    const touch = event.pointerType !== 'mouse';
    const kind = partAt(spot, touch);
    if (!kind) return false;
    // From the crate the deck is small: there it only starts and stops.
    if (distant > 0.5 && kind !== 'record' && kind !== 'press') return false;
    hold = { kind, at: angleAt(spot), turned: 0, yaw: position.yaw, slip: position.yaw - bearing(spot.x, spot.y), x: event.clientX, y: event.clientY, moved: 0, since: performance.now(), fader, pending: touch && kind !== 'press' };
    if (held('fader')) setFader(spot.low.y);
    if (kind !== 'record') event.preventDefault();
    stage.invalidate();
    return true;
  }
  const hint = (event) => {
    const part = partAt(locate(event), false);
    if (distant > 0.5) return part === 'record' || part === 'press' ? 'pointer' : '';
    return { arm: 'grab', fader: 'ns-resize', press: 'pointer', record: 'grab' }[part] ?? '';
  };
  function drag(event) {
    if (!hold) return;
    const spot = locate(event);
    if (!spot) return;
    const [dx, dy] = [event.clientX - hold.x, event.clientY - hold.y];
    hold.moved = Math.max(hold.moved, Math.hypot(dx, dy));
    if (hold.pending) {
      hold.at = angleAt(spot);
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
      hold.pending = false;
    }
    if (hold.kind === 'record') {
      const at = angleAt(spot);
      hold.turned += ((at - hold.at + 540) % 360) - 180;
      hold.at = at;
    } else if (hold.kind === 'arm') {
      hold.yaw = yawTowards(spot.x, spot.y, hold.slip);
    } else if (hold.kind === 'fader') {
      setFader(spot.low.y);
    }
    stage.invalidate();
  }
  function letGo() {
    if (!hold) return;
    const { kind, moved, since, yaw } = hold;
    hold = null;
    const tap = moved < 6 && performance.now() - since < 400;
    if (kind === 'press' || (kind === 'record' && tap)) onTap?.();
    if (kind === 'arm') {
      if (tap) onTap?.();
      else if (radiusForYaw(yaw) < OUTER + 8) onDrop?.(progressForYaw(yaw));
      else {
        parked = true;
        onPark?.();
      }
    }
    stage.invalidate();
  }
  // The browser took the gesture over for scrolling: never a tap.
  function cancel() {
    if (hold?.kind === 'fader') setFader(hold.fader);
    hold = null;
    stage.invalidate();
  }

  let shown = 0;
  let dress = null; // what puts the next label and sleeve on
  let etched = false;
  record.updateWorldMatrix(true, true);
  const top = new Box3().setFromObject(vinylMesh).max.y;
  return {
    update, frame, grab, drag, letGo, cancel, hint, catchUp,
    // A quick swipe scrolls the page; once the arm or the fader is in hand, the page stays put.
    get grips() { return held('arm') || held('fader'); },
    idle() {
      if (hold) cancel();
      engine.setRate(pitch);
    },
    setDistant(share) { distant = share; },
    // The sleeve behind the deck, for the crate to take over: it goes there with the camera.
    sleeve: { stand, thick: SLEEVE.thick, get there() { return !atEnd && camera.aspect > 0.95; }, get standing() { return this.there ? Math.max(1 - swap * 8, 0) : 0; } },
    takeSleeve(on) { taken = on; },
    // Changing the record: the arm goes to its rest, the record is lifted off, another one lands.
    clear() { clearing = true; },
    get isClear() { return distanceToArm(0, 0, position.yaw) > OUTER + 8; },
    lift() { record.visible = false; },
    land() {
      record.visible = true;
      clearing = false;
      dress?.();
    },
    // Where a record lies on the platter: height of its upper face, and its turn in radians.
    top,
    get turn() { return -recordAngle * DEG; },
    // Label, sleeve and track bands of the release on the deck. While the record is being
    // changed they wait for land().
    async show({ title, year, kind, tracks, trackCount, cover: src }) {
      const turn = ++shown;
      dress = null;
      const [print, art] = await Promise.all([labelTexture({ title, year, kind, tracks }), coverTexture(src).catch(() => null)]);
      if (turn !== shown) {
        print.dispose();
        art?.dispose();
        return;
      }
      dress = () => {
        dress = null;
        labelMesh.material.map?.dispose();
        labelMesh.material.map = print;
        labelMesh.material.color.set('#ffffff');
        labelMesh.material.needsUpdate = true;
        vinyl.setTracks(trackCount);
        if (!art) return;
        sleeve.wear(0, title);
        sleeve.paint(0, art.image);
        sleeve.sharpen(0, 0, art);
        sleeve.fade(0, 1);
        cover?.dispose();
        cover = art;
      };
      if (!clearing) dress();
      stage.refreshShadows();
      stage.invalidate();
    },
    // The same deck at the foot of the page: needle in the run-out, `line` etched beside the label.
    async setEnd(on, line) {
      atEnd = on;
      raised = false;
      if (on && line && !etched) {
        etched = true;
        vinyl.setEtch(await etchTexture(line, ETCH));
      }
      if (!engine.status().loaded) {
        position = { yaw: on ? RUN_OUT : REST_YAW, lift: 0 };
        recordAngle = platterAngle = on ? READABLE : 0;
      }
      stage.refreshShadows();
      stage.invalidate();
    },
    raise(up) {
      raised = up;
      stage.invalidate();
    },
    scrollTo(progress) {
      scroll = progress;
      stage.invalidate();
    },
  };
}
