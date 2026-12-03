// Rewrites the "Live projects" part of the GitHub profile README from site/data/live.json.
// Only the text between the two markers changes; everything else in the README is left alone.
// Run after fetch-status.mjs.
//   node scripts/update-profile.mjs             commits to the profile repo (needs PROFILE_TOKEN)
//   node scripts/update-profile.mjs README.md   rewrites a local file instead
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const START = '<!-- live-projects:start -->';
const END = '<!-- live-projects:end -->';

const config = JSON.parse(await readFile(join(ROOT, 'projects.json'), 'utf8'));
const { projects } = JSON.parse(await readFile(join(ROOT, 'site', 'data', 'live.json'), 'utf8'));

// UTC so the text only changes when a push does, not with the time zone of whoever runs this.
const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const cell = (text) => String(text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

function section() {
  const rows = [...projects]
    .sort((a, b) => new Date(b.pushedAt) - new Date(a.pushedAt))
    .map((p) => {
      const links = [
        p.url && `[Live](${p.url})`,
        p.portfolioPage && config.portfolioUrl && `[Case study](${config.portfolioUrl}/projects/${p.portfolioPage})`,
        p.repoUrl && `[Code](${p.repoUrl})`,
      ].filter(Boolean);
      return `| **${cell(p.name)}** | ${cell(p.summary)} | ${p.status.emoji} ${p.status.label} | ${date.format(new Date(p.pushedAt))} | ${links.join(' · ')} |`;
    });
  return [
    START,
    '| Project | What it is | Status | Last update | Links |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '<sub>Updated automatically. Status shows how recently each project got new code: 🟢 this week · 🟡 this month · 🟠 last 3 months · ⚪ older.</sub>',
    END,
  ].join('\n');
}

function rewrite(readme) {
  const from = readme.indexOf(START);
  const to = readme.indexOf(END);
  if (from < 0 || to < from) throw new Error(`Profile README has no ${START} ... ${END} markers; add them where the list should go.`);
  // Keep the README's own line endings.
  const eol = readme.includes('\r\n') ? '\r\n' : '\n';
  return readme.slice(0, from) + section().replace(/\n/g, eol) + readme.slice(to + END.length);
}

const localFile = process.argv[2];
if (localFile) {
  const before = await readFile(localFile, 'utf8');
  const after = rewrite(before);
  if (after === before) console.log('Profile README unchanged.');
  else { await writeFile(localFile, after); console.log(`Updated ${localFile}`); }
  process.exit(0);
}

const token = process.env.PROFILE_TOKEN;
if (!token) {
  console.log('PROFILE_TOKEN not set, skipping the profile update.');
  process.exit(0);
}

const api = `https://api.github.com/repos/${config.profileRepo}/contents/README.md`;
const headers = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'project-panel',
  Authorization: `Bearer ${token}`,
};

const res = await fetch(api, { headers });
if (!res.ok) throw new Error(`${res.status} ${res.statusText} reading ${config.profileRepo}/README.md`);
const file = await res.json();
const before = Buffer.from(file.content, 'base64').toString('utf8');
const after = rewrite(before);
if (after === before) {
  console.log('Profile README unchanged.');
  process.exit(0);
}

const put = await fetch(api, {
  method: 'PUT',
  headers,
  body: JSON.stringify({ message: 'Update live projects', content: Buffer.from(after).toString('base64'), sha: file.sha }),
});
if (!put.ok) throw new Error(`${put.status} ${put.statusText} writing ${config.profileRepo}/README.md: ${await put.text()}`);
console.log(`Updated ${config.profileRepo}/README.md`);
