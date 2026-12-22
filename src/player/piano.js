// The playable grand: fifteen notes of a sampled concert grand (Salamander Grand Piano by
// Alexander Holm, CC BY 3.0), each stretched to the keys around it. Nothing loads until the
// camera has sat down at the keyboard.
import { sharedContext } from './context';

const urls = import.meta.glob('../three/samples/*.m4a', { query: '?url', import: 'default', eager: true });
const SAMPLES = Object.entries(urls)
  .map(([path, url]) => ({ midi: Number(path.match(/(\d+)\.m4a$/)[1]), url }))
  .sort((a, b) => a.midi - b.midi);
const UNDAMPED = 68; // the top notes of a real grand have no dampers

const bytes = new Map();
const buffers = new Map();
const sounding = new Map();
let bus = null;

export const nearestSample = (midi, notes = SAMPLES) =>
  notes.reduce((best, note) => (Math.abs(note.midi - midi) < Math.abs(best.midi - midi) ? note : best));

const fetchBytes = (sample) => {
  if (!bytes.has(sample.midi)) {
    const pending = fetch(sample.url).then((response) => {
      if (!response.ok) throw new Error(`sample ${response.status}`);
      return response.arrayBuffer();
    });
    pending.catch(() => bytes.delete(sample.midi));
    bytes.set(sample.midi, pending);
  }
  return bytes.get(sample.midi);
};

// Downloads the notes ahead of the first press, from the middle of the keyboard outwards.
export const prepare = () => {
  [...SAMPLES].sort((a, b) => Math.abs(a.midi - 63) - Math.abs(b.midi - 63)).forEach((sample) => fetchBytes(sample).catch(() => {}));
};

// A small room: decaying noise, a little darker as it fades.
function room(context) {
  const length = Math.floor(context.sampleRate * 1.6);
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      low += (Math.random() * 2 - 1 - low) * (0.5 - t * 0.4);
      data[i] = low * (1 - t) ** 3.2;
    }
  }
  const reverb = context.createConvolver();
  reverb.buffer = impulse;
  return reverb;
}

function output(context) {
  if (bus) return bus;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.ratio.value = 4;
  const wet = context.createGain();
  wet.gain.value = 0.22;
  bus = context.createGain();
  bus.gain.value = 1.5;
  bus.connect(limiter);
  bus.connect(wet).connect(room(context)).connect(limiter);
  limiter.connect(context.destination);
  return bus;
}

async function decoded(context, sample) {
  if (!buffers.has(sample.midi)) {
    const data = await fetchBytes(sample);
    if (!buffers.has(sample.midi)) buffers.set(sample.midi, await context.decodeAudioData(data.slice(0)));
  }
  return buffers.get(sample.midi);
}

// Call from a press: browsers only allow sound to start there. `key` counts from the lowest A.
export async function press(key, velocity = 0.7) {
  const context = sharedContext();
  if (!context) return;
  const voice = { released: false };
  release(key);
  sounding.set(key, voice);
  const midi = 21 + key;
  const sample = nearestSample(midi);
  const asked = context.currentTime;
  let buffer;
  try {
    buffer = await decoded(context, sample);
  } catch {
    return;
  }
  // A note that arrives long after its press is worse than a missed one.
  if (context.currentTime - asked > 0.6 || (voice.released && context.currentTime - asked > 0.25)) return;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = 2 ** ((midi - sample.midi) / 12);
  const gain = context.createGain();
  gain.gain.value = 0.25 + velocity ** 1.6 * 0.95;
  source.connect(gain).connect(output(context));
  source.start();
  Object.assign(voice, { source, gain, context });
  if (voice.released) damp(voice, key);
}

function damp({ gain, source, context }, key) {
  if (!gain || key >= UNDAMPED) return;
  // The very first touch is heard only as the finger lifts: let that note ring for a moment.
  const now = context.currentTime + (context.state === 'running' ? 0 : 0.35);
  gain.gain.setTargetAtTime(0, now, 0.09);
  source.stop(now + 0.8);
}

export function release(key) {
  const voice = sounding.get(key);
  if (!voice) return;
  sharedContext(); // on a touch screen sound may start when the finger lifts, not when it lands
  sounding.delete(key);
  voice.released = true;
  damp(voice, key);
}

export const releaseAll = () => [...sounding.keys()].forEach(release);
