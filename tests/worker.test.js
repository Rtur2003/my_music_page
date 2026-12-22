import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import worker from '../worker/index';

const URL_LIVE = 'https://site.test/api/releases';
const collection = {
  wrapperType: 'collection', artistId: 1758593368, collectionId: 9, collectionName: 'Brand New - Single', trackCount: 1,
  releaseDate: '2030-01-01T08:00:00Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/a/100x100bb.jpg',
};
let store;
let waiting;

const ask = async (url = URL_LIVE, init) => {
  const env = { ASSETS: { fetch: async () => new Response('static') } };
  const response = await worker.fetch(new Request(url, init), env, { waitUntil: (job) => waiting.push(job) });
  await Promise.all(waiting);
  return response;
};
const appleSays = (reply) => vi.stubGlobal('fetch', vi.fn(async () => reply()));

beforeEach(() => {
  store = new Map();
  waiting = [];
  vi.stubGlobal('caches', {
    default: {
      match: async (request) => store.get(request.url)?.clone(),
      put: async (request, response) => void store.set(request.url, response),
    },
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('answers with the live list and serves the next visitor from cache', async () => {
  appleSays(() => Response.json({ results: [collection] }));
  const { releases } = await (await ask()).json();
  expect(releases[0].title).toBe('Brand New');
  expect(releases.length).toBeGreaterThan(50);
  const calls = fetch.mock.calls.length;
  await ask(`${URL_LIVE}?x=1`);
  expect(fetch).toHaveBeenCalledTimes(calls);
});

test('keeps the last good list while Apple is down', async () => {
  appleSays(() => Response.json({ results: [collection] }));
  await ask();
  store.delete(URL_LIVE);
  appleSays(() => new Response('no', { status: 403 }));
  const response = await ask();
  expect(response.status).toBe(200);
  expect((await response.json()).releases[0].title).toBe('Brand New');
  expect(response.headers.get('Cache-Control')).toBe('public, max-age=600');
});

test('answers 204 when there has never been a live list', async () => {
  appleSays(() => new Response('no', { status: 403 }));
  expect((await ask()).status).toBe(204);
});

test('only GET reaches the endpoint; everything else is the static site', async () => {
  const refused = await ask(URL_LIVE, { method: 'POST' });
  expect([refused.status, refused.headers.get('Allow')]).toEqual([405, 'GET']);
  expect(await (await ask('https://site.test/en/')).text()).toBe('static');
});
