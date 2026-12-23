// @vitest-environment happy-dom
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as engine from '../src/player/engine';
import { PlayerProvider, usePlayer } from '../src/player/PlayerContext';

vi.mock('../src/player/engine', () => ({
  start: vi.fn(async () => {}),
  stop: vi.fn(),
  toggle: vi.fn(),
  subscribe: () => () => {},
  status: () => ({ loaded: false, playing: false }),
}));

const record = { id: 'a', preview: 'a.m4a' };
let player;
let root;
const Probe = () => {
  const current = usePlayer();
  useEffect(() => { player = current; });
  return null;
};

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<PlayerProvider><Probe /></PlayerProvider>));
});
afterEach(() => act(async () => root.unmount()));
const play = (...args) => act(async () => player.play(...args));

test('a preview plays on the deck; pressing it again pauses', async () => {
  await play(record);
  expect(player.mode).toBe('deck');
  await play(record);
  expect(engine.start).toHaveBeenCalledTimes(1);
  expect(engine.toggle).toHaveBeenCalledTimes(1);
});

test('dropping the needle on the same record moves it instead of pausing', async () => {
  await play(record);
  await play(record, 0.4);
  expect(engine.toggle).not.toHaveBeenCalled();
  expect(engine.start).toHaveBeenLastCalledWith('a.m4a', 0.4, false);
});

test('switching records quickly never opens the embed', async () => {
  engine.start.mockRejectedValueOnce(Object.assign(new Error('interrupted'), { name: 'AbortError' }));
  await play(record);
  expect(player.mode).toBe('deck');
});

test('a preview that cannot play, and a record without one, open the embed', async () => {
  engine.start.mockRejectedValueOnce(Object.assign(new Error('format'), { name: 'NotSupportedError' }));
  await play(record);
  expect(player.mode).toBe('embed');
  await play({ id: 'b' });
  expect(player.mode).toBe('embed');
  expect(engine.stop).toHaveBeenCalled();
});

test('a record that comes over from the crate sounds when the needle is down', async () => {
  const bring = vi.fn(() => true);
  await act(async () => player.setCourier(bring));
  await play(record);
  expect(bring).toHaveBeenCalledWith(record);
  expect(engine.start).toHaveBeenLastCalledWith('a.m4a', undefined, true);
});

test('putting a record on does not play it', async () => {
  await act(async () => player.put(record));
  expect(player).toMatchObject({ platter: record, release: null, playing: false });
  expect(engine.start).not.toHaveBeenCalled();
});

test('closing stops the music, the record stays on the turntable', async () => {
  await play(record);
  await act(async () => player.close());
  expect(player).toMatchObject({ release: null, mode: null, playing: false, platter: record });
});
