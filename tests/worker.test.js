import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import committed from '../src/data/releases.json';
import worker from '../worker/index';

const URL_LIVE = 'https://site.test/api/releases';
const collection = {
  wrapperType: 'collection', artistId: 1758593368, collectionId: 9, collectionName: 'Brand New - Single', trackCount: 1,
  releaseDate: '2030-01-01T08:00:00Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/a/100x100bb.jpg',
};
let store;
let waiting;

const ask = async (url = URL_LIVE, init = {}, secrets = {}) => {
  const env = { ...secrets, ASSETS: { fetch: async () => new Response('static') } };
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

test('a kept list never hides a release that was deployed after it', async () => {
  const [newest] = committed;
  store.set(`${URL_LIVE}/last-good`, Response.json({ updatedAt: '2026-01-01', releases: committed.slice(1) }));
  appleSays(() => new Response('no', { status: 403 }));
  const body = await (await ask()).json();
  expect(body.releases.map(({ id }) => id)).toContain(newest.id);
  expect(body.updatedAt).toBe('2026-01-01');
});

test('a list without Apple neither lasts nor replaces the kept one', async () => {
  const secrets = { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' };
  const kept = JSON.stringify({ updatedAt: '2026-01-01', releases: committed });
  store.set(`${URL_LIVE}/last-good`, new Response(kept));
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).includes('itunes')) return new Response('no', { status: 403 });
    return Response.json(String(url).includes('token') ? { access_token: 't' } : { items: [], next: null });
  }));
  const response = await ask(URL_LIVE, {}, secrets);
  const { releases } = await response.json();
  expect(releases.filter(({ preview }) => preview)).toHaveLength(committed.filter(({ preview }) => preview).length);
  expect(response.headers.get('Cache-Control')).toBe('public, max-age=600');
  expect(await store.get(`${URL_LIVE}/last-good`).text()).toBe(kept);
});

test('answers 204 when there has never been a live list, without asking Apple for every visitor', async () => {
  appleSays(() => new Response('no', { status: 403 }));
  expect((await ask()).status).toBe(204);
  const calls = fetch.mock.calls.length;
  expect((await ask()).status).toBe(204);
  expect(fetch).toHaveBeenCalledTimes(calls);
});

test('only GET reaches the endpoint; everything else is the static site', async () => {
  const refused = await ask(URL_LIVE, { method: 'POST' });
  expect([refused.status, refused.headers.get('Allow')]).toEqual([405, 'GET']);
  expect(await (await ask('https://site.test/en/')).text()).toBe('static');
});
