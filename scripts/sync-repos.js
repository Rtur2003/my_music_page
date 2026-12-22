// prebuild: refresh src/data/repos.json (stars, language, last push) for the
// projects in src/data/projects.js from the public GitHub API. GITHUB_TOKEN is
// optional (higher rate limit). Never fails the build: a repository that cannot be
// read keeps its last known facts, and one that is not public (404) loses its link.
import { readFile, writeFile } from 'node:fs/promises';
import { TRACKS } from '../src/data/projects.js';

const target = new URL('../src/data/repos.json', import.meta.url);
const current = JSON.parse(await readFile(target, 'utf8').catch(() => '{}'));
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'hasan-arthur-site' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const entries = await Promise.all(TRACKS.map(async ({ repo }) => {
  const known = current[repo] ?? null;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) {
      console.warn(`sync-repos: ${repo} is not public`);
      return [repo, { ...known, closed: true }];
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return [repo, { stars: data.stargazers_count, language: data.language, pushedAt: data.pushed_at.slice(0, 10) }];
  } catch (error) {
    console.warn(`sync-repos: ${repo}: ${error.message}; keeping the known facts`);
    return [repo, known];
  }
}));
await writeFile(target, `${JSON.stringify(Object.fromEntries(entries.filter(([, facts]) => facts)), null, 2)}\n`);
console.log(`sync-repos: ${entries.length} repos`);
