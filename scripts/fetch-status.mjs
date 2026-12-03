// Reads projects.json, asks the GitHub API about each repo, and writes site/data/status.json (the panel)
// and site/data/live.json (the projects marked live, read by the portfolio and the profile).
// Only metadata and commit history are read; no source code is downloaded.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { statusOf } from '../site/status.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.github.com';
const DAY = 86_400_000;
const WEEKS = 12;
const MAX_PAGES = 10; // up to 1,000 commits per repo for the 12-week chart

const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) console.warn('No GH_TOKEN set: only public repos will load, with a low rate limit.');

// Retries network failures and 5xx a few times; GitHub drops the odd connection.
async function request(url, attempt = 1) {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'project-panel',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
    if (res.status < 500 || attempt >= 3) return res;
  } catch (err) {
    if (attempt >= 3) throw err;
  }
  await new Promise((r) => setTimeout(r, 1000 * attempt));
  return request(url, attempt + 1);
}

async function gh(path, { ok = [] } = {}) {
  const res = await request(path.startsWith('http') ? path : API + path);
  if (ok.includes(res.status)) return { res, data: null };
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} on ${path}`);
  return { res, data: await res.json() };
}

function link(res, rel) {
  const match = res.headers.get('link')?.match(new RegExp(`<([^>]+)>;\\s*rel="${rel}"`));
  return match?.[1];
}

// Counts a list without downloading it: ask for one item per page, then read the last page number.
// 409 means the repo is empty.
async function count(path) {
  const { res, data } = await gh(`${path}${path.includes('?') ? '&' : '?'}per_page=1`, { ok: [409] });
  if (!data) return { total: 0, first: null };
  const last = link(res, 'last');
  return { total: last ? Number(new URL(last).searchParams.get('page')) : data.length, first: data[0] ?? null };
}

async function recentCommits(repo, since) {
  const commits = [];
  let url = `/repos/${repo}/commits?since=${since.toISOString()}&per_page=100`;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const { res, data } = await gh(url, { ok: [409] });
    if (!data) break;
    commits.push(...data);
    url = link(res, 'next');
  }
  return commits;
}

async function loadProject(fullName, now) {
  const { data: repo } = await gh(`/repos/${fullName}`);
  const [recent, commits, pulls, release] = await Promise.all([
    recentCommits(fullName, new Date(now - WEEKS * 7 * DAY)),
    count(`/repos/${fullName}/commits`),
    count(`/repos/${fullName}/pulls?state=open`),
    gh(`/repos/${fullName}/releases/latest`, { ok: [404] }).then((r) => r.data),
  ]);

  // weekly[0] is the oldest week, weekly[WEEKS - 1] is the last 7 days.
  const weekly = Array(WEEKS).fill(0);
  let commits30d = 0;
  for (const c of recent) {
    const age = Math.max(0, now - new Date(c.commit.committer.date));
    const week = WEEKS - 1 - Math.floor(age / (7 * DAY));
    if (week >= 0) weekly[week]++;
    if (age < 30 * DAY) commits30d++;
  }

  const last = commits.first;
  return {
    name: repo.name,
    fullName: repo.full_name,
    url: repo.html_url,
    homepage: repo.homepage || null,
    description: repo.description,
    private: repo.private,
    archived: repo.archived,
    language: repo.language,
    topics: repo.topics ?? [],
    stars: repo.stargazers_count,
    defaultBranch: repo.default_branch,
    createdAt: repo.created_at,
    pushedAt: repo.pushed_at,
    totalCommits: commits.total,
    commits30d,
    weekly,
    weeklyCapped: recent.length >= MAX_PAGES * 100,
    // open_issues_count includes pull requests, so take them out.
    openIssues: Math.max(0, repo.open_issues_count - pulls.total),
    openPRs: pulls.total,
    lastCommit: last && {
      message: last.commit.message.split('\n')[0],
      date: last.commit.committer.date,
      author: last.author?.login ?? last.commit.author.name,
      url: last.html_url,
    },
    release: release && {
      tag: release.tag_name,
      name: release.name,
      date: release.published_at,
      url: release.html_url,
    },
  };
}

const config = JSON.parse(await readFile(join(ROOT, 'projects.json'), 'utf8'));
const now = Date.now();

// An entry is "repo", "owner/repo", or { "repo", "name", "live": true, "url", "summary", "portfolioPage" }.
const projects = await Promise.all(
  config.projects.map(async (entry) => {
    const { repo, name, live, url, summary, portfolioPage } = typeof entry === 'string' ? { repo: entry } : entry;
    const fullName = repo.includes('/') ? repo : `${config.owner}/${repo}`;
    const liveInfo = live ? { name: name ?? null, url: url ?? null, summary: summary ?? null, portfolioPage: portfolioPage ?? null } : null;
    try {
      const project = await loadProject(fullName, now);
      console.log(`ok   ${fullName}`);
      return { ...project, live: liveInfo };
    } catch (err) {
      console.error(`fail ${fullName}: ${err.message}`);
      return { name: fullName.split('/')[1], fullName, url: `https://github.com/${fullName}`, live: liveInfo, error: err.message };
    }
  }),
);

const generatedAt = new Date(now).toISOString();
await mkdir(join(ROOT, 'site', 'data'), { recursive: true });
await writeFile(
  join(ROOT, 'site', 'data', 'status.json'),
  JSON.stringify({ title: config.title, generatedAt, panelRepo: process.env.GITHUB_REPOSITORY || null, weeks: WEEKS, projects }, null, 2),
);

// live.json is public on purpose: the portfolio and the profile read it. Keep it to what you would
// show anyone, so no commit messages, and no repo link for private repos.
const live = projects
  .filter((p) => p.live && !p.error)
  .map((p) => {
    const status = statusOf(p, now);
    return {
      name: p.live.name ?? p.name,
      repo: p.name,
      summary: p.live.summary ?? p.description,
      url: p.live.url ?? p.homepage,
      repoUrl: p.private ? null : p.url,
      portfolioPage: p.live.portfolioPage,
      language: p.language,
      topics: p.topics,
      status: { key: status.key, label: status.label, emoji: status.emoji },
      pushedAt: p.pushedAt,
      release: p.release && { tag: p.release.tag, url: p.private ? null : p.release.url },
    };
  });
await writeFile(join(ROOT, 'site', 'data', 'live.json'), JSON.stringify({ generatedAt, projects: live }, null, 2));

const failed = projects.filter((p) => p.error).length;
console.log(`Wrote ${projects.length} projects (${failed} failed) to site/data/status.json, ${live.length} live to live.json`);
if (failed === projects.length) process.exit(1);
