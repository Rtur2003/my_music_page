import { beforeEach, expect, test, vi } from 'vitest';

let context;
let sources;
let piano;
const node = (extra = {}) => ({ connect: (next) => next, gain: { value: 1, setTargetAtTime: vi.fn() }, threshold: {}, ratio: {}, ...extra });

beforeEach(async () => {
  vi.resetModules();
  sources = [];
  vi.stubGlobal('window', {
    AudioContext: class {
      constructor() {
        context = this;
        Object.assign(this, {
          state: 'suspended', currentTime: 0, sampleRate: 100, destination: {},
          resume: vi.fn(async () => {}),
          decodeAudioData: async () => ({}),
          createBuffer: () => ({ getChannelData: () => [] }),
          createGain: () => node(), createConvolver: () => node(), createDynamicsCompressor: () => node(),
          createBufferSource: () => {
            const source = node({ playbackRate: {}, start: vi.fn(), stop: vi.fn() });
            sources.push(source);
            return source;
          },
        });
      }
    },
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(8))));
  piano = await import('../src/player/piano');
});

test('lifting the finger unlocks the sound, and the first note still rings', async () => {
  await piano.press(40);
  context.resume.mockClear();
  piano.release(40);
  expect(context.resume).toHaveBeenCalled();
  expect(sources[0].stop.mock.calls[0][0]).toBeGreaterThan(1);
});

test('a released key is damped at once; the top notes ring on, as on a real grand', async () => {
  await piano.press(40);
  await piano.press(80);
  context.state = 'running';
  piano.release(40);
  piano.release(80);
  expect(sources[0].stop).toHaveBeenCalledWith(0.8);
  expect(sources[1].stop).not.toHaveBeenCalled();
});
