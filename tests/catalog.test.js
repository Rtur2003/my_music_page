import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PREVIEW_ORIGIN, fetchAppleReleases, mergeReleases, titleKey } from '../shared/catalog.js';

const ARTIST = 1758593368;

function fakeFetch(routes) {
  return async (url) => {
    const entity = new URL(url).searchParams.get('entity');
    const body = routes[entity];
    if (body instanceof Error) throw body;
    if (typeof body === 'number') return { ok: false, status: body, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ results: body }) };
  };
}

const album = (over = {}) => ({
  wrapperType: 'collection',
  artistId: ARTIST,
  collectionId: 1,
  collectionName: 'Night Drive - Single',
  releaseDate: '2025-03-14T07:00:00Z',
  trackCount: 1,
  artworkUrl100: 'https://is1.mzstatic.com/image/thumb/x/100x100bb.jpg',
  ...over,
});

test('titleKey ignores the Single/EP suffix, case, spacing and punctuation', () => {
  assert.equal(titleKey('Night Drive - Single'), titleKey('night drive'));
  assert.equal(titleKey('Going into Pywel(Remaster)'), titleKey('Going into Pywel (Remaster)'));
  assert.equal(titleKey('Yağmur - EP'), titleKey('Yagmur'));
});

test('titleKey folds Turkish dotless i instead of dropping it', () => {
  assert.equal(titleKey('Işık'), titleKey('Isik'));
  assert.notEqual(titleKey('Işık'), titleKey('Şk'));
});

test('titleKey keeps punctuation-only titles distinct', () => {
  assert.notEqual(titleKey('!'), titleKey('?'));
});

test('mergeReleases keeps Spotify ids and covers, fills dates from Apple', () => {
  const base = [{ id: 's1', title: 'Night Drive', spotifyId: 'abc', cover: 'spotify.jpg', type: 'single' }];
  const apple = [{ title: 'Night Drive', appleId: 9, date: '2025-03-14', year: 2025, tracks: 1, cover: 'apple.jpg', type: 'album' }];
  const [merged] = mergeReleases(base, apple);
  assert.equal(merged.id, 's1');
  assert.equal(merged.cover, 'spotify.jpg');
  assert.equal(merged.type, 'single');
  assert.equal(merged.appleId, 9);
  assert.equal(merged.date, '2025-03-14');
});

test('mergeReleases takes cover and type from Apple when Spotify does not know the release', () => {
  const base = [{ id: 'c1', title: 'Rain', cover: 'old.jpg', type: 'album' }];
  const apple = [{ title: 'Rain', appleId: 3, date: '2024-01-01', year: 2024, cover: 'apple.jpg', type: 'ep' }];
  const [merged] = mergeReleases(base, apple);
  assert.equal(merged.cover, 'apple.jpg');
  assert.equal(merged.type, 'ep');
});

test('mergeReleases adds Apple-only releases and sorts newest first', () => {
  const base = [{ id: 's1', title: 'Old', date: '2023-05-01' }];
  const apple = [{ title: 'New', appleId: 7, date: '2025-01-01' }];
  const out = mergeReleases(base, apple);
  assert.deepEqual(out.map((r) => r.id), ['am7', 's1']);
});

test('mergeReleases does not mutate its input', () => {
  const base = [{ id: 's1', title: 'A' }];
  const snapshot = structuredClone(base);
  mergeReleases(base, [{ title: 'A', appleId: 1, date: '2025-01-01' }]);
  assert.deepEqual(base, snapshot);
});

test('fetchAppleReleases normalises collections and attaches the first track preview', async () => {
  const preview = `${PREVIEW_ORIGIN}a.m4a`;
  const releases = await fetchAppleReleases(fakeFetch({
    album: [album(), album({ collectionId: 2, artistId: 1 }), { wrapperType: 'artist' }],
    song: [
      { wrapperType: 'track', collectionId: 1, trackNumber: 2, previewUrl: `${PREVIEW_ORIGIN}b.m4a` },
      { wrapperType: 'track', collectionId: 1, trackNumber: 1, previewUrl: preview },
      { wrapperType: 'track', collectionId: 1, trackNumber: 0, previewUrl: 'https://elsewhere.example/x.m4a' },
    ],
  }));
  assert.equal(releases.length, 1);
  const [r] = releases;
  assert.equal(r.title, 'Night Drive');
  assert.equal(r.type, 'single');
  assert.equal(r.year, 2025);
  assert.equal(r.date, '2025-03-14');
  assert.equal(r.preview, preview);
  assert.match(r.cover, /300x300bb\.jpg$/);
});

test('fetchAppleReleases still works when previews fail', async () => {
  const releases = await fetchAppleReleases(fakeFetch({ album: [album()], song: new Error('offline') }));
  assert.equal(releases.length, 1);
  assert.equal(releases[0].preview, undefined);
});

test('fetchAppleReleases throws when the album lookup fails', async () => {
  await assert.rejects(fetchAppleReleases(fakeFetch({ album: 503, song: [] })), /HTTP 503/);
});
