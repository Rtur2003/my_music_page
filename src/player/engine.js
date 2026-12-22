import { keyLevels } from './spectrum';

// The page's own turntable: plays a release's 30-second Apple preview through
// Web Audio and exposes its live spectrum, so the visuals follow the actual
// recording instead of a fake loop. Browser-only; created on first play.
let audio = null;
let context = null;
let analyser = null;
let bins = null;
let keyAnalyser = null;
let keyBins = null;
let startAt = 0;
const listeners = new Set();

const emit = () => listeners.forEach((listener) => listener());

function element() {
  if (audio) return audio;
  audio = new Audio();
  // Apple's preview CDN answers with CORS; without this the analyser reads silence.
  audio.crossOrigin = 'anonymous';
  audio.preload = 'none';
  // A turntable bends pitch with speed, so a hand on the record should too.
  audio.preservesPitch = false;
  audio.addEventListener('loadedmetadata', () => {
    if (startAt) audio.currentTime = startAt * audio.duration;
    startAt = 0;
  });
  ['play', 'playing', 'pause', 'ended', 'waiting', 'timeupdate', 'durationchange', 'error'].forEach((type) =>
    audio.addEventListener(type, emit),
  );
  return audio;
}

// Must run inside the click that starts playback (autoplay policy).
function connect() {
  if (context) {
    if (context.state === 'suspended') context.resume();
    return;
  }
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  context = new AudioContext();
  analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.8;
  const source = context.createMediaElementSource(element());
  source.connect(analyser);
  // The piano needs to tell neighbouring notes apart, so it gets a longer window.
  keyAnalyser = context.createAnalyser();
  keyAnalyser.fftSize = 16384;
  keyAnalyser.smoothingTimeConstant = 0.35;
  source.connect(keyAnalyser);
  keyBins = new Uint8Array(keyAnalyser.frequencyBinCount);
  analyser.connect(context.destination);
  bins = new Uint8Array(analyser.frequencyBinCount);
}

// `at` (0 to 1) drops the needle part-way into the record.
export function start(url, at = 0) {
  const el = element();
  connect();
  el.playbackRate = 1;
  if (el.src !== url) {
    startAt = at;
    el.src = url;
  } else if (at) {
    seek(at * el.duration);
  }
  return el.play();
}

export function toggle() {
  if (!audio?.src) return;
  if (audio.paused || audio.ended) audio.play().catch(() => {});
  else audio.pause();
}

export function stop() {
  if (!audio) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  emit();
}

export function seek(seconds) {
  if (audio?.src && Number.isFinite(audio.duration)) audio.currentTime = Math.min(Math.max(seconds, 0), audio.duration);
}

// Record speed as a share of 33⅓ rpm. Browsers cannot play backwards or very slowly:
// below that the needle goes quiet, as it does under a held record.
export function setRate(rate) {
  if (!audio) return;
  audio.muted = rate < 0.07;
  if (!audio.muted) audio.playbackRate = Math.min(rate, 4);
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function status() {
  if (!audio?.src) return { loaded: false, playing: false, ended: false, buffering: false, time: 0, duration: 30, failed: false };
  return {
    loaded: true,
    playing: !audio.paused && !audio.ended,
    ended: audio.ended,
    buffering: !audio.paused && audio.readyState < 3,
    time: audio.currentTime,
    duration: Number.isFinite(audio.duration) ? audio.duration : 30,
    failed: Boolean(audio.error),
  };
}

const isPlaying = () => Boolean(audio && audio.src && !audio.paused && !audio.ended);

// Log-spaced band energies (0–1) from ~40 Hz to ~14 kHz, written into `out`.
// Returns false while nothing is playing, so callers can let their visuals rest.
export function readBands(out) {
  if (!analyser || !isPlaying()) {
    out.fill(0);
    return false;
  }
  analyser.getByteFrequencyData(bins);
  const hzPerBin = context.sampleRate / analyser.fftSize;
  const n = out.length;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(1, Math.floor((40 * Math.pow(350, i / n)) / hzPerBin));
    const hi = Math.max(lo + 1, Math.floor((40 * Math.pow(350, (i + 1) / n)) / hzPerBin));
    let sum = 0;
    for (let b = lo; b < hi; b++) sum += bins[b];
    out[i] = sum / ((hi - lo) * 255);
  }
  return true;
}

// How strongly each of the 88 piano keys sounds right now (0 to 1), written into `out`.
export function readKeys(out) {
  if (!keyAnalyser || !isPlaying()) {
    out.fill(0);
    return false;
  }
  keyAnalyser.getByteFrequencyData(keyBins);
  keyLevels(keyBins, context.sampleRate / keyAnalyser.fftSize, out);
  return true;
}
