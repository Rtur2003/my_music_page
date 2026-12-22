import {
  BoxGeometry, Mesh, MeshStandardMaterial, Plane, PointLight, Quaternion, Raycaster,
  SpotLight, Vector2, Vector3,
} from 'three';
import * as engine from '../player/engine';
import modelUrl from './models/turntable.glb.gz?url';
import shadeUrl from './models/turntable-ao.webp?url';
import { catalogue, createStage, lightPool, loadModel, shade, smooth } from './stage';
import { coverTexture, labelTexture, shadeTexture } from './artwork';
import { vinylMaterial } from './vinyl';
import {
  cue, overRecord, OUTER, PLAY_SPEED, progressForYaw, radiusForYaw, REST_YAW, spin, yawForProgress, yawForRadius, yawTowards,
} from './deckMotion';

const DEG = Math.PI / 180;
const RINGS = 34;
const FADER = { x: 241.5, y: -72.5, reach: 48 };
const LEAD_IN = yawForRadius(OUTER + 1);
const GRAB = 150; // a finger that rests this long means the deck, not the page

// Camera: [eye, target, field of view] per moment. One hundred millimetres is one unit.
const SHOTS = {
  wide: {
    rest: [[-0.9, 6.9, 8.7], [-1.62, 0.46, -0.62], 31.5],
    near: [[-1.75, 1.0, 3.35], [-0.72, -0.06, 0], 25],
  },
  tall: {
    rest: [[0.2, 10.5, 12.6], [0.45, 0.12, -0.2], 30],
    near: [[-0.9, 1.5, 4.4], [0, -0.42, 0], 26],
  },
};

export async function createDeck(canvas, { onTap, onDrop, onPark, onBeat, onLost }) {
  const [model, contact] = await Promise.all([loadModel(modelUrl), shadeTexture(shadeUrl)]);
  const { nodes, materials } = catalogue(model);
  const { platter, record, arm, armPitch, startButton, lift, cueLever, faderKnob } = nodes;

  const vinylMesh = record.children.find((child) => child.material.name === 'vinyl');
  const labelMesh = record.children.find((child) => child.material.name === 'label');
  const dots = platter.children.find((child) => child.isInstancedMesh);
  const vinyl = vinylMaterial(vinylMesh.matrix);
  vinylMesh.material = vinyl.material;
  labelMesh.material = new MeshStandardMaterial({ name: 'label', color: '#e9e8e4', roughness: 0.68 });
  for (const name of ['plinth', 'platter', 'alu']) materials[name].envMapIntensity = 1.1;
  Object.assign(materials.chrome, { envMapIntensity: 1.8, roughness: 0.15 });

  const stage = await createStage(canvas, {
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
    ],
    key: { at: [-5, 9, -4.5], power: 2.2, reach: 5.2 },
  });
  const { scene, camera } = stage;
  // Contact shading baked from above (models/turntable.py), on the parts that lie flat.
  shade(model, contact, { left: -1.8, right: 2.73, near: 1.77, far: -1.76 }, ['plinth', 'black', 'alu']);
  scene.add(model);

  scene.add(lightPool({
    radius: 6.6, color: '#202024', at: [0.3, -1.32, -0.4], softness: 13,
    draw: (ctx) => ctx.fillRect(-2.06, -1.32, 4.45, 3.44),
  }));

  const card = new MeshStandardMaterial({ color: '#17151b', roughness: 0.7 });
  const cover = new MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.42 });
  const sleeve = new Mesh(new BoxGeometry(3.15, 3.15, 0.045), [card, card, card, card, cover, card]);
  sleeve.castShadow = sleeve.receiveShadow = true;
  sleeve.position.set(-0.2, 1.22, -2.72);
  sleeve.rotation.set(-0.2, 0.05, 0.012, 'YXZ');
  scene.add(sleeve);
  // What the sleeve stands on: a low black cabinet behind the deck.
  const stand = new Mesh(new BoxGeometry(4.6, 0.98, 0.9), new MeshStandardMaterial({ color: '#0e0e0f', roughness: 0.5 }));
  stand.position.set(0.2, -0.83, -2.72);
  stand.castShadow = stand.receiveShadow = true;
  scene.add(stand);

  // Red means sound: the strobe wakes with the music, and so does the stylus lamp.
  const strobe = new PointLight('#ff4b2b', 0, 1.6, 1.8);
  strobe.position.set(-1.36, 0.16, 0.92);
  const lamp = new SpotLight('#ffe3b8', 0, 4, 0.55, 0.7, 1.4);
  lamp.position.set(0.9, 0.62, 1.7);
  lamp.target.position.set(0.75, 0.2, 0.3);
  scene.add(strobe, lamp, lamp.target);

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bands = new Float32Array(RINGS);
  const levels = new Float32Array(RINGS);
  const leverRest = cueLever.quaternion.clone();
  const lean = new Quaternion();
  const sideways = new Vector3(0, 0, 1);
  const look = { eye: new Vector3(), target: new Vector3(), stylus: new Vector3() };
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
  let hover = null;
  let parked = false;
  const held = (kind) => hold?.kind === kind && !hold.pending;

  // The motor keeps running while nobody watches: no spin-up on return, no bend in the music.
  function catchUp() {
    if (engine.status().playing) platterSpeed = recordSpeed = still ? 0 : PLAY_SPEED * pitch;
  }
  function onSight(seen) {
    if (seen) return catchUp();
    if (hold) cancel();
    return engine.setRate(pitch);
  }

  function update(dt) {
    clock += dt;
    const { loaded, playing, ended, time, duration } = engine.status();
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
    } else if (loaded && !ended && !parked) {
      position = cue(before, yawForProgress(time / duration), true, dt);
    } else {
      const reach = smooth(0.12, 0.62, scrollShown);
      position = cue(before, REST_YAW + (LEAD_IN - REST_YAW) * reach, reach < 0.02, dt);
    }
    const inGroove = position.lift < 0.05 && overRecord(position.yaw);
    const wobble = inGroove ? Math.sin(recordAngle * DEG) : 0;
    arm.rotation.y = position.yaw + wobble * 0.0007;
    armPitch.rotation.x = -position.lift * 0.042 + wobble * 0.0005;
    lift.position.y = position.lift * 0.012;
    cueLever.quaternion.copy(leverRest).multiply(lean.setFromAxisAngle(sideways, position.lift * 0.42));
    const armMoved = Math.abs(position.yaw - before.yaw) > 1e-5 || Math.abs(position.lift - before.lift) > 1e-4;
    if (armMoved || press > 0.01) stage.refreshShadows();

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
    vinyl.setBands(levels, live);
    const bass = (bands[0] + bands[1] + bands[2] + bands[3]) / 4;
    beat = still ? 0 : Math.max(bass * bass, beat * 0.86);
    onBeat?.(beat);
    strobe.intensity = glow * 0.55;
    lamp.intensity = glow * 5 + smooth(0.4, 0.8, scrollShown) * (1 - glow) * 1.6;
    materials.lens.emissiveIntensity = 0.12 + glow * 2.4;
    materials.led33.emissiveIntensity = glow * 3;
    materials.lamp.emissiveIntensity = Math.min(1, lamp.intensity) * 3;

    frameCamera(dt);
    const settling = Math.abs(scroll - scrollShown) > 0.0004;
    return playing || hold !== null || settling || armMoved || live > 0 || glow > 0.004 && glow < 0.996
      || Math.abs(platterSpeed) > 0.4 || Math.abs(recordSpeed) > 0.4 || beat > 0.001 || press > 0.01;
  }

  function frameCamera(dt) {
    // Upright screens have no room beside the title for the sleeve.
    sleeve.visible = stand.visible = camera.aspect > 0.95;
    scrollShown += (scroll - scrollShown) * (still ? 1 : 1 - Math.exp(-dt * 9));
    const { rest, near } = camera.aspect > 0.95 ? SHOTS.wide : SHOTS.tall;
    const t = still ? 0 : smooth(0.05, 0.92, scrollShown);
    // The close-up follows the stylus, wherever the arm has carried it.
    const { eye, target, stylus } = look;
    nodes.armPitch.updateWorldMatrix(true, false);
    stylus.set(0, -0.2, 2.3).applyMatrix4(nodes.armPitch.matrixWorld);
    const mix = (i, k) => rest[i][k] * (1 - t) + (near[i][k] + [stylus.x, stylus.y, stylus.z][k]) * t;
    eye.set(mix(0, 0), mix(0, 1) + Math.sin(t * Math.PI) * 0.6, mix(0, 2));
    target.set(mix(1, 0), mix(1, 1), mix(1, 2));
    // Wide windows see more table, narrow ones step back so the deck still fits.
    const fit = camera.aspect > 0.95 ? Math.max(1, 1.62 / camera.aspect) : Math.max(1, 0.535 / camera.aspect);
    eye.sub(target).multiplyScalar(1 + (fit - 1) * (1 - t)).add(target);
    camera.position.copy(eye);
    camera.lookAt(target);
    const fov = rest[2] + (near[2] - rest[2]) * t;
    if (Math.abs(camera.fov - fov) > 0.001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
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
    const tip = [198.2 + 230 * Math.sin(position.yaw), 83.5 - 230 * Math.cos(position.yaw)];
    // Distance to the outer half of the arm: the headshell and the tube beside it.
    const from = [tip[0] * 0.55 + 198.2 * 0.45, tip[1] * 0.55 + 83.5 * 0.45];
    const span = [tip[0] - from[0], tip[1] - from[1]];
    const along = Math.min(Math.max(((x - from[0]) * span[0] + (y - from[1]) * span[1]) / (span[0] ** 2 + span[1] ** 2), 0), 1.08);
    if (Math.hypot(x - from[0] - span[0] * along, y - from[1] - span[1] * along) < 15 + slack) return 'arm';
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

  const down = (event) => {
    if (event.button !== 0 || hold) return;
    const spot = locate(event);
    const touch = event.pointerType !== 'mouse';
    const kind = partAt(spot, touch);
    if (!kind) return;
    canvas.setPointerCapture(event.pointerId);
    hold = { kind, id: event.pointerId, at: angleAt(spot), turned: 0, yaw: position.yaw, x: event.clientX, y: event.clientY, moved: 0, since: performance.now(), fader, pending: touch && kind !== 'press' };
    if (held('fader')) setFader(spot.low.y);
    if (kind !== 'record') event.preventDefault();
    canvas.style.cursor = 'grabbing';
    stage.invalidate();
  };
  const move = (event) => {
    if (!hold) {
      const next = partAt(locate(event), false);
      if (next !== hover) {
        hover = next;
        canvas.style.cursor = { arm: 'grab', fader: 'ns-resize', press: 'pointer', record: 'grab' }[next] ?? '';
      }
      return;
    }
    if (event.pointerId !== hold.id) return;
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
      hold.yaw = yawTowards(spot.x, spot.y);
    } else if (hold.kind === 'fader') {
      setFader(spot.low.y);
    }
    stage.invalidate();
  };
  const up = (event) => {
    if (!hold || event.pointerId !== hold.id) return;
    const { kind, moved, since, yaw } = hold;
    hold = null;
    canvas.style.cursor = '';
    hover = null;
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
  };
  // The browser took the gesture over for scrolling: never a tap.
  function cancel() {
    if (hold?.kind === 'fader') setFader(hold.fader);
    hold = null;
    stage.invalidate();
  }
  // A quick swipe scrolls the page; once the arm or the fader is in hand, the page stays put.
  const grip = (event) => {
    if ((held('arm') || held('fader')) && event.cancelable) event.preventDefault();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('touchmove', grip, { passive: false });
  const unsubscribe = engine.subscribe(stage.invalidate);

  let shown = 0;
  return {
    // Label, sleeve and track bands of the release on the deck.
    async show({ title, year, kind, tracks, trackCount, cover: src }) {
      const turn = ++shown;
      const [print, art] = await Promise.all([labelTexture({ title, year, kind, tracks }), coverTexture(src).catch(() => null)]);
      if (turn !== shown) return;
      labelMesh.material.map?.dispose();
      labelMesh.material.map = print;
      labelMesh.material.color.set('#ffffff');
      labelMesh.material.needsUpdate = true;
      if (art) {
        cover.map?.dispose();
        cover.map = cover.emissiveMap = art;
        cover.emissive.set('#ffffff');
        cover.emissiveIntensity = 0.42;
        cover.color.set('#ffffff');
        cover.needsUpdate = true;
      }
      vinyl.setTracks(trackCount);
      stage.refreshShadows();
      stage.invalidate();
    },
    scrollTo(progress) {
      scroll = progress;
      stage.invalidate();
    },
    async ready() {
      await stage.ready();
      catchUp();
    },
    stage,
    dispose() {
      unsubscribe();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('touchmove', grip);
      stage.dispose();
    },
  };
}
