import { describe, expect, test } from 'vitest';
import { projectUrl, TRACKS } from '../src/data/projects';
import repos from '../src/data/repos.json' with { type: 'json' };
import { headTags, llmsTxt, sitemapXml } from '../src/seo/seo';

describe('projects', () => {
  const track = { repo: 'me/tool', url: 'https://github.com/me/tool' };

  test('a closed repository is listed without a link', () => {
    expect(projectUrl(track, {})).toBe(track.url);
    expect(projectUrl(track, { 'me/tool': { closed: true } })).toBeNull();
    for (const { repo } of TRACKS.filter((item) => repos[item.repo]?.closed)) expect(llmsTxt()).not.toContain(`https://github.com/${repo})`);
  });

  test('a project with its own site keeps that link, in the right language', () => {
    const own = { ...track, url: 'https://tool.test/', urlEn: 'https://tool.test/en/' };
    expect(projectUrl(own, { 'me/tool': { closed: true } })).toBe(own.url);
    expect(projectUrl(own, {}, 'en')).toBe(own.urlEn);
  });

  test('every project is described in both languages', () => {
    for (const { tr, en, name } of TRACKS) expect([name, Boolean(tr && en)]).toEqual([name, true]);
  });
});

describe('search engines', () => {
  test.each(['tr', 'en'])('the %s head has one title, a canonical and valid JSON-LD', (lang) => {
    const head = headTags(lang);
    expect(head.match(/<title>/g)).toHaveLength(1);
    expect(head).toMatch(/rel="canonical"/);
    const blocks = [...head.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)];
    expect(blocks.length).toBeGreaterThan(0);
    for (const [, body] of blocks) expect(() => JSON.parse(body)).not.toThrow();
  });

  test('the sitemap lists both pages', () => {
    expect(sitemapXml('2026-01-01').match(/<loc>/g)).toHaveLength(2);
  });
});
