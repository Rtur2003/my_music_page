import { beforeEach, describe, expect, test, vi } from 'vitest';

class FakeAudio extends EventTarget {
  paused = true;
  ended = false;
  muted = false;
  error = null;
  duration = NaN;
  currentTime = 0;
  playbackRate = 1;
  readyState = 4;
  src = '';
  play = vi.fn(async () => { this.paused = false; this.dispatchEvent(new Event('play')); });
  pause = vi.fn(() => { this.paused = true; this.dispatchEvent(new Event('pause')); });
  load = vi.fn();
  removeAttribute() { this.src = ''; }
}

let audio;
let engine;
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('window', {});
  vi.stubGlobal('Audio', class { constructor() { audio = new FakeAudio(); return audio; } });
  engine = await import('../src/player/engine');
});
const metadata = (duration) => {
  audio.duration = duration;
  audio.dispatchEvent(new Event('loadedmetadata'));
};

test('works without Web Audio: plays, only the visuals rest', async () => {
  await engine.start('a.m4a');
  expect(engine.status()).toMatchObject({ loaded: true, playing: true, failed: false });
  expect(engine.readBands(new Float32Array(4))).toBe(false);
  expect(engine.readKeys(new Float32Array(88))).toBe(false);
});

describe('dropping the needle', () => {
  test('part-way into a new record waits for its length', async () => {
    await engine.start('a.m4a', 0.5);
    expect(audio.currentTime).toBe(0);
    metadata(30);
    expect(audio.currentTime).toBe(15);
  });

  test('on the record already playing seeks at once', async () => {
    await engine.start('a.m4a');
    metadata(30);
    await engine.start('a.m4a', 0.2);
    expect(audio.currentTime).toBeCloseTo(6);
  });

  test('on the lead-in starts the record over', async () => {
    await engine.start('a.m4a');
    metadata(30);
    audio.currentTime = 20;
    await engine.start('a.m4a', 0);
    expect(audio.currentTime).toBe(0);
  });

  test('before the length is known is not forgotten', async () => {
    await engine.start('a.m4a');
    await engine.start('a.m4a', 0.5);
    metadata(30);
    expect(audio.currentTime).toBe(15);
  });
});

test('a held record goes quiet, a pushed one keeps to what browsers allow', async () => {
  await engine.start('a.m4a');
  engine.setRate(0);
  expect(audio.muted).toBe(true);
  engine.setRate(9);
  expect(audio).toMatchObject({ muted: false, playbackRate: 4 });
});

test('the next record starts at full speed and out loud', async () => {
  await engine.start('a.m4a');
  engine.setRate(0);
  await engine.start('b.m4a');
  expect(audio).toMatchObject({ muted: false, playbackRate: 1 });
});

test('subscribers hear changes until they leave', async () => {
  const listener = vi.fn();
  const leave = engine.subscribe(listener);
  await engine.start('a.m4a');
  expect(listener).toHaveBeenCalled();
  leave();
  listener.mockClear();
  engine.stop();
  expect(listener).not.toHaveBeenCalled();
  expect(engine.status().loaded).toBe(false);
});

describe('a record still on its way to the platter', () => {
  test('counts as playing, but sounds only when the needle is down', async () => {
    const started = engine.start('a.m4a', undefined, true);
    expect(audio.paused).toBe(true);
    expect(engine.status()).toMatchObject({ playing: true, waiting: true });
    engine.drop();
    await started;
    expect(audio.paused).toBe(false);
    expect(engine.status()).toMatchObject({ playing: true, waiting: false });
  });

  test('sounds in any case after a while', async () => {
    vi.useFakeTimers();
    const started = engine.start('a.m4a', undefined, true);
    vi.advanceTimersByTime(6000);
    vi.useRealTimers();
    await started;
    expect(audio.paused).toBe(false);
  });

  test.each(['toggle', 'stop'])('stays quiet after %s()', async (change) => {
    const started = engine.start('a.m4a', undefined, true);
    engine[change]();
    await expect(started).rejects.toMatchObject({ name: 'AbortError' });
    engine.drop();
    expect(audio.paused).toBe(true);
    expect(engine.status()).toMatchObject({ playing: false, waiting: false });
  });

  test('makes room for the next one', async () => {
    const first = engine.start('a.m4a', undefined, true);
    const second = engine.start('b.m4a', undefined, true);
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    engine.drop();
    await second;
    expect(audio).toMatchObject({ paused: false, src: 'b.m4a' });
  });
});
