import { describe, expect, test, vi } from 'vitest';
import { fetchAppleReleases, mergeReleases } from '../shared/catalog';

const ARTIST = 1758593368;
const album = (id, name, more = {}) => ({
  wrapperType: 'collection', artistId: ARTIST, collectionId: id, collectionName: name, trackCount: 1,
  releaseDate: '2026-03-04T08:00:00Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/a/100x100bb.jpg', ...more,
});
const song = (collectionId, trackNumber, previewUrl) => ({ wrapperType: 'track', collectionId, trackNumber, previewUrl });
const answer = (results) => ({ ok: true, json: async () => ({ results }) });
const apple = (albums, songs) => vi.fn(async (url) => answer(url.includes('entity=album') ? albums : songs));

describe('Apple', () => {
  test('normalises titles, types and covers, and takes the first track as preview', async () => {
    const [release] = await fetchAppleReleases(apple([album(1, 'Rain - EP')], [
      song(1, 2, 'https://audio-ssl.itunes.apple.com/two.m4a'),
      song(1, 1, 'https://audio-ssl.itunes.apple.com/one.m4a'),
    ]));
    expect(release).toMatchObject({ title: 'Rain', type: 'ep', year: 2026, date: '2026-03-04', preview: 'https://audio-ssl.itunes.apple.com/one.m4a' });
    expect(release.cover).toMatch(/300x300bb\.jpg$/);
  });

  test('other artists and previews from unknown hosts are dropped', async () => {
    const releases = await fetchAppleReleases(apple(
      [album(1, 'Mine'), album(2, 'Not mine', { artistId: 5 })],
      [song(1, 1, 'https://example.com/one.m4a')],
    ));
    expect(releases).toHaveLength(1);
    expect(releases[0]).not.toHaveProperty('preview');
  });

  test('a refused storefront is followed by the next one', async () => {
    const good = apple([album(1, 'Mine')], []);
    const flaky = vi.fn(async (url) => (url.includes('country=tr') ? { ok: false, status: 403 } : good(url)));
    expect(await fetchAppleReleases(flaky)).toHaveLength(1);
  });

  test('gives up with the reason when every storefront refuses', async () => {
    await expect(fetchAppleReleases(async () => ({ ok: false, status: 403 }))).rejects.toThrow('itunes album: HTTP 403');
  });
});

describe('merge', () => {
  test('joins the same record from both services and sorts newest first', () => {
    const merged = mergeReleases(
      [{ id: 's1', spotifyId: 's1', title: 'Going into Pywel (Remaster)', cover: 'spotify', type: 'single' }],
      [
        { title: 'Going into Pywel(Remaster)', date: '2026-01-01', year: 2026, tracks: 1, appleId: 1, cover: 'apple', type: 'album', preview: 'p' },
        { title: 'Newer', date: '2026-05-01', year: 2026, tracks: 1, appleId: 2, cover: 'apple', type: 'single' },
      ],
    );
    expect(merged.map((release) => release.title)).toEqual(['Newer', 'Going into Pywel (Remaster)']);
    expect(merged[1]).toMatchObject({ spotifyId: 's1', appleId: 1, cover: 'spotify', type: 'single', preview: 'p' });
    expect(merged[0].id).toBe('am2');
  });

  test('titles made of punctuation stay apart', () => {
    expect(mergeReleases([], [{ title: '!', appleId: 1 }, { title: '?', appleId: 2 }])).toHaveLength(2);
  });
});
