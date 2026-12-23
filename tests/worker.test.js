import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import worker from '../worker/index.js';

const realFetch = globalThis.fetch;
let stored;

beforeEach(() => {
  stored = new Map();
  globalThis.caches = {
    default: {
      match: async (req) => stored.get(req.url),
      put: async (req, res) => { stored.set(req.url, res); },
    },
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.caches;
});

const ctx = () => {
  const pending = [];
  return { pending, waitUntil: (p) => pending.push(p) };
};
const env = { ASSETS: { fetch: async (req) => new Response(`asset:${new URL(req.url).pathname}`) } };

test('non-API paths are served from the static assets', async () => {
  const res = await worker.fetch(new Request('https://site.test/en/'), env, ctx());
  assert.equal(await res.text(), 'asset:/en/');
});

test('/api/releases rejects other methods with 405 and an Allow header', async () => {
  const res = await worker.fetch(new Request('https://site.test/api/releases', { method: 'POST' }), env, ctx());
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('Allow'), 'GET');
});

test('/api/releases answers 204 when no live source responds', async () => {
  globalThis.fetch = async () => { throw new Error('offline'); };
  const res = await worker.fetch(new Request('https://site.test/api/releases'), env, ctx());
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
});

test('/api/releases merges Apple data, caches it, and serves the cached copy next time', async () => {
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls += 1;
    const entity = new URL(url).searchParams.get('entity');
    const results = entity === 'album'
      ? [{
          wrapperType: 'collection', artistId: 1758593368, collectionId: 42,
          collectionName: 'A Brand New Release - Single', releaseDate: '2099-01-01T00:00:00Z',
          trackCount: 1, artworkUrl100: 'https://img.test/100x100bb.jpg',
        }]
      : [];
    return new Response(JSON.stringify({ results }), { headers: { 'Content-Type': 'application/json' } });
  };
  const c = ctx();
  const res = await worker.fetch(new Request('https://site.test/api/releases'), env, c);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.releases[0].id, 'am42');
  assert.match(res.headers.get('Cache-Control'), /max-age=\d+/);
  await Promise.all(c.pending);

  const before = calls;
  const again = await worker.fetch(new Request('https://site.test/api/releases?x=1'), env, ctx());
  assert.equal(again.status, 200);
  assert.equal(calls, before, 'second request is served from the cache');
});
