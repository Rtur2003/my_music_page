// From spectrum to keyboard. Pure functions, so they can be tested without a sound card.
export const KEYS = 88;
export const keyFrequency = (key) => 27.5 * 2 ** (key / 12); // key 0 is the lowest A

// Level at each key's fundamental, keeping only notes that stand out from their
// neighbours and are not just the overtone of a louder note below. `bins` are the
// analyser's byte magnitudes.
export function keyLevels(bins, hzPerBin, out) {
  const raw = new Float32Array(KEYS);
  let loudest = 0;
  for (let key = 0; key < KEYS; key++) {
    const centre = keyFrequency(key) / hzPerBin;
    const from = Math.max(1, Math.round(centre * 0.985));
    const to = Math.max(from, Math.round(centre * 1.015));
    for (let bin = from; bin <= to && bin < bins.length; bin++) raw[key] = Math.max(raw[key], bins[bin] / 255);
    loudest = Math.max(loudest, raw[key]);
  }
  for (let key = 0; key < KEYS; key++) {
    const level = raw[key];
    const peak = level > (raw[key - 1] ?? 0) && level >= (raw[key + 1] ?? 0);
    // Octave, twelfth, two octaves: the overtones a single string always brings along.
    const overtone = [12, 19, 24].some((gap) => key >= gap && raw[key - gap] > level * 1.12);
    out[key] = peak && !overtone && level > 0.3 && level > loudest * 0.72 ? level : 0;
  }
  return out;
}
