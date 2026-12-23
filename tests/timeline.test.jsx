// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Timeline from '../src/components/Timeline';

// Newest first, like the catalogue. Nothing came out in 2024.
const releases = [
  { id: 'd', title: 'D', date: '2025-06-01', tracks: 1 },
  { id: 'c', title: 'C', date: '2025-02-01', tracks: 3 },
  { id: 'b', title: 'B', date: '2023-09-01', tracks: 1 },
  { id: 'a', title: 'A', date: '2023-03-01', tracks: 1 },
];
let root;
let host;
let onSeek;

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  onSeek = vi.fn();
  host = document.createElement('div');
  root = createRoot(host);
  await act(async () => root.render(<Timeline releases={releases} chosen={releases[0]} current={null} playing={false} onSeek={onSeek} onPlay={() => {}} en />));
});
afterEach(() => act(async () => root.unmount()));
const year = (label) => [...host.querySelectorAll('button')].find((button) => button.textContent === label);

test('a year goes to its first record', async () => {
  await act(async () => year('2025').click());
  expect(onSeek).toHaveBeenLastCalledWith(releases[1]);
  await act(async () => year('2023').click());
  expect(onSeek).toHaveBeenLastCalledWith(releases[3]);
});

test('a year without a record cannot be chosen', () => {
  expect(year('2024').disabled).toBe(true);
});
