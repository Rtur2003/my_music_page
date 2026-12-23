// Which piano key a finger, a mouse or a computer key means. Free of three.js.
// Keys count from 0, the lowest A; middle C is 39.
export const MIDDLE_C = 39;
export const isBlack = (key) => [1, 4, 6, 9, 11].includes(key % 12);

const NAMES = {
  en: ['A', 'A♯', 'B', 'C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯'],
  tr: ['La', 'La♯', 'Si', 'Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯'],
};
export const noteName = (key, lang = 'en') => NAMES[lang][key % 12] + Math.floor((key + 9) / 12);

// Physical positions, so the layout is the same on Q, F and AZERTY keyboards:
// the home row is white keys from C, the row above it the black ones.
const HOME = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
  KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
};
export function keyForCode(code, octave = 0) {
  if (!(code in HOME)) return null;
  const key = MIDDLE_C + HOME[code] + octave * 12;
  return key >= 0 && key < 88 ? key : null;
}
export const shiftOctave = (octave, by) => Math.min(Math.max(octave + by, -3), 3);

// `boxes`: one { x0, x1, z0, z1 } per key as seen from above, z towards the player.
export function keyAt(boxes, x, z) {
  let white = null;
  for (let key = 0; key < boxes.length; key++) {
    const { x0, x1, z0, z1 } = boxes[key];
    // The gap between two white keys still belongs to one of them.
    const gap = isBlack(key) ? 0 : (x1 - x0) * 0.06;
    if (x < x0 - gap || x > x1 + gap || z < z0 || z > z1) continue;
    if (isBlack(key)) return key;
    white = key;
  }
  return white;
}
