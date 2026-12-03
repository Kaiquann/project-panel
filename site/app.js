const DAY = 86_400_000;

// Status comes from the last push. Order matters: first match wins.
const STATUSES = [
  { key: 'active', label: 'Active', icon: '●', maxDays: 7, hint: 'Pushed in the last 7 days' },
  { key: 'slowing', label: 'Slowing', icon: '◐', maxDays: 30, hint: 'Last push 8 to 30 days ago' },
  { key: 'quiet', label: 'Quiet', icon: '○', maxDays: 90, hint: 'Last push 31 to 90 days ago' },
  { key: 'dormant', label: 'Dormant', icon: '◌', maxDays: Infinity, hint: 'No push for over 90 days' },
];
const ARCHIVED = { key: 'archived', label: 'Archived', icon: '■', hint: 'Archived on GitHub' };
const ERROR = { key: 'error', label: 'No access', icon: '!', hint: 'Could not read this repo' };

const $ = (sel) => document.querySelector(sel);
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
const state = { data: null, filter: 'all', q: '', sort: store.get('sort', 'pushed'), view: store.get('view', 'cards') };

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const short = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
const full = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

function ago(iso) {
  const s = (new Date(iso) - Date.now()) / 1000;
  const units = [['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3_600], ['minute', 60]];
  for (const [unit, size] of units) if (Math.abs(s) >= size) return rtf.format(Math.round(s / size), unit);
  return 'just now';
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function statusOf(p) {
  if (p.error) return ERROR;
  if (p.archived) return ARCHIVED;
  const days = (Date.now() - new Date(p.pushedAt)) / DAY;
  return STATUSES.find((s) => days <= s.maxDays);
}

function statusHtml(s) {
  return `<span class="status s-${s.key}" title="${esc(s.hint)}"><span class="icon" aria-hidden="true">${s.icon}</span>${s.label}</span>`;
}

// Week i of n covers [generatedAt - (n - i) weeks, generatedAt - (n - i - 1) weeks).
function weekLabel(i, n) {
  if (i === n - 1) return 'Last 7 days';
  const end = new Date(new Date(state.data.generatedAt) - (n - 1 - i) * 7 * DAY);
  const start = new Date(end - 7 * DAY + DAY);
  return `${short.format(start)} – ${short.format(end)}`;
}

function barPath(x, y, w, h, r) {
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// Weekly commit bars, oldest on the left, the last 7 days in the accent color.
function sparkline(weekly, { width = 156, height = 36 } = {}) {
  const n = weekly.length;
  const slot = width / n;
  const barW = slot - 2;
  const max = Math.max(1, ...weekly);
  const bars = weekly.map((v, i) => {
    const x = i * slot;
    const tip = `${weekLabel(i, n)}: ${v} commit${v === 1 ? '' : 's'}`;
    const hit = `<rect class="hit" x="${x}" y="0" width="${slot}" height="${height}" data-tip="${esc(tip)}"/>`;
    if (!v) return `${hit}<rect class="zero" x="${x}" y="${height - 2}" width="${barW}" height="2" rx="1"/>`;
    const h = Math.max(3, (v / max) * height);
    return `${hit}<path class="bar${i === n - 1 ? ' now' : ''}" d="${barPath(x, height - h, barW, h, 3)}"/>`;
  });
  const label = `Commits per week, oldest to newest: ${weekly.join(', ')}`;
  return `<svg class="spark" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">${bars.join('')}</svg>`;
}

function renderKpis(projects) {
  const ok = projects.filter((p) => !p.error);
  const counts = Object.fromEntries([...STATUSES, ARCHIVED, ERROR].map((s) => [s.key, 0]));
  for (const p of projects) counts[statusOf(p).key]++;
  const sum = (key) => ok.reduce((t, p) => t + (p[key] ?? 0), 0);
  const weeks = state.data.weeks;
  const weekly = Array.from({ length: weeks }, (_, i) => ok.reduce((t, p) => t + (p.weekly?.[i] ?? 0), 0));
  const privateCount = ok.filter((p) => p.private).length;

  const tile = (label, value, sub, extra = '') =>
    `<div class="tile"><div class="tile-label">${label}</div><div class="tile-row"><div><div class="tile-value">${value}</div><div class="tile-sub">${sub}</div></div>${extra}</div></div>`;

  $('#kpis').innerHTML = [
    tile('Projects', projects.length, `${ok.length - privateCount} public · ${privateCount} private${counts.error ? ` · ${counts.error} no access` : ''}`),
    tile('Active this week', counts.active, `${counts.slowing} more pushed this month`),
    tile('Need attention', counts.quiet + counts.dormant, `${counts.quiet} quiet · ${counts.dormant} dormant`),
    tile('Open issues', compact.format(sum('openIssues')), `${sum('openPRs')} open pull requests`),
    tile('Commits, last 30 days', compact.format(sum('commits30d')), `${compact.format(sum('totalCommits'))} all time`, sparkline(weekly, { width: 96, height: 32 })),
  ].join('');
}

function renderChips(projects) {
  const all = [...STATUSES, ARCHIVED, ERROR];
  const counts = Object.fromEntries(all.map((s) => [s.key, 0]));
  for (const p of projects) counts[statusOf(p).key]++;
  const chip = (key, inner, n) =>
    `<button type="button" class="chip" data-filter="${key}" aria-pressed="${state.filter === key}">${inner}<span class="n">${n}</span></button>`;
  $('#chips').innerHTML = [
    chip('all', 'All', projects.length),
    ...all.filter((s) => counts[s.key] || s.maxDays).map((s) => chip(s.key, statusHtml(s), counts[s.key])),
  ].join('');
}

function visible(projects) {
  const q = state.q.trim().toLowerCase();
  const rows = projects.filter((p) => {
    if (state.filter !== 'all' && statusOf(p).key !== state.filter) return false;
    if (!q) return true;
    return [p.name, p.description, p.language, ...(p.topics ?? [])].some((v) => v?.toLowerCase().includes(q));
  });
  const by = {
    pushed: (a, b) => new Date(b.pushedAt ?? 0) - new Date(a.pushedAt ?? 0),
    name: (a, b) => a.name.localeCompare(b.name),
    commits30d: (a, b) => (b.commits30d ?? -1) - (a.commits30d ?? -1),
    totalCommits: (a, b) => (b.totalCommits ?? -1) - (a.totalCommits ?? -1),
    openIssues: (a, b) => (b.openIssues ?? -1) - (a.openIssues ?? -1),
  }[state.sort];
  return rows.sort(by);
}

function card(p) {
  const s = statusOf(p);
  const head = `<div class="card-head"><div><a class="card-title" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>${
    p.error ? '' : `<span class="badge">${p.private ? 'Private' : 'Public'}</span>`
  }</div>${statusHtml(s)}</div>`;
  if (p.error) {
    return `<article class="card">${head}<p class="error-msg">Could not read this repo (${esc(p.error)}). If it is private, check that the PANEL_TOKEN secret can see it.</p></article>`;
  }

  const commit = p.lastCommit
    ? `<div class="commit" title="${esc(p.lastCommit.message)}"><a href="${esc(p.lastCommit.url)}" target="_blank" rel="noopener">${esc(p.lastCommit.message)}</a> · ${esc(p.lastCommit.author)}, ${ago(p.lastCommit.date)}</div>`
    : '<div class="commit">No commits yet</div>';
  const week12 = p.weekly.reduce((a, b) => a + b, 0);
  const facts = [
    `<span title="Last push to any branch: ${esc(full.format(new Date(p.pushedAt)))}">Pushed <b>${ago(p.pushedAt)}</b></span>`,
    `<span><b>${compact.format(p.totalCommits)}</b> commits</span>`,
    `<span><b>${p.openIssues}</b> issues</span>`,
    `<span><b>${p.openPRs}</b> PRs</span>`,
    p.release && `<a href="${esc(p.release.url)}" target="_blank" rel="noopener" title="Released ${esc(ago(p.release.date))}">Release <b>${esc(p.release.tag)}</b></a>`,
    p.language && `<span>${esc(p.language)}</span>`,
    p.stars ? `<span>★ ${p.stars}</span>` : '',
    p.homepage && `<a href="${esc(p.homepage)}" target="_blank" rel="noopener">Site ↗</a>`,
  ].filter(Boolean);

  return `<article class="card">${head}
    <p class="desc${p.description ? '' : ' none'}">${esc(p.description || 'No description')}</p>
    ${commit}
    <div class="activity">
      <div><div class="activity-label">Last 30 days</div><div class="activity-value">${p.commits30d} commit${p.commits30d === 1 ? '' : 's'}</div>
      <div class="activity-label">${week12}${p.weeklyCapped ? '+' : ''} in ${p.weekly.length} weeks</div></div>
      ${sparkline(p.weekly)}
    </div>
    <div class="facts">${facts.join('')}</div>
  </article>`;
}

function table(rows) {
  const cell = (v, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${v ?? '–'}</td>`;
  const body = rows.map((p) => `<tr>
    ${cell(`<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>`)}
    ${cell(statusHtml(statusOf(p)))}
    ${cell(p.error ? null : p.private ? 'Private' : 'Public')}
    ${cell(p.pushedAt && `<span title="${esc(full.format(new Date(p.pushedAt)))}">${ago(p.pushedAt)}</span>`)}
    ${cell(p.lastCommit && esc(p.lastCommit.message), 'msg')}
    ${cell(p.commits30d, 'num')}
    ${cell(p.totalCommits, 'num')}
    ${cell(p.openIssues, 'num')}
    ${cell(p.openPRs, 'num')}
    ${cell(p.release && esc(p.release.tag))}
    ${cell(p.language && esc(p.language))}
  </tr>`).join('');
  return `<div class="table-wrap"><table>
    <thead><tr><th>Project</th><th>Status</th><th>Visibility</th><th>Last push</th><th>Last commit</th>
    <th class="num">Commits 30d</th><th class="num">Total commits</th><th class="num">Issues</th><th class="num">PRs</th><th>Release</th><th>Language</th></tr></thead>
    <tbody>${body}</tbody></table></div>`;
}

function render() {
  const { projects } = state.data;
  renderChips(projects);
  const rows = visible(projects);
  $('#list').innerHTML = rows.length ? (state.view === 'table' ? table(rows) : `<div class="cards">${rows.map(card).join('')}</div>`) : '';
  $('#empty').hidden = rows.length > 0;
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', b.dataset.view === state.view);
  $('#sort').value = state.sort;
}

function renderHeader() {
  const { title, generatedAt, panelRepo } = state.data;
  if (title) { $('#title').textContent = title; document.title = title; }
  const updated = $('#updated');
  updated.textContent = `Updated ${ago(generatedAt)}`;
  updated.title = full.format(new Date(generatedAt));
  if (panelRepo) {
    const refresh = $('#refresh');
    refresh.href = `https://github.com/${panelRepo}/actions/workflows/update.yml`;
    refresh.title = 'Opens GitHub Actions. Press "Run workflow" there to refresh now.';
    refresh.hidden = false;
  }
}

function bindTooltip() {
  const tip = $('#tip');
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el) return;
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(window.innerWidth - t.width - 8, Math.max(8, r.left + r.width / 2 - t.width / 2))}px`;
    tip.style.top = `${r.top - t.height - 6}px`;
  });
  document.addEventListener('pointerout', (e) => { if (e.target.closest?.('[data-tip]')) tip.hidden = true; });
  window.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });
}

function bindControls() {
  $('#search').addEventListener('input', (e) => { state.q = e.target.value; render(); });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; store.set('sort', state.sort); render(); });
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { state.filter = b.dataset.filter; render(); }
  });
  document.querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) { state.view = b.dataset.view; store.set('view', state.view); render(); }
  });
  $('#theme').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    store.set('theme', document.documentElement.dataset.theme);
  });
}

async function main() {
  bindControls();
  bindTooltip();
  try {
    const res = await fetch(`data/status.json?t=${Date.now()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.data = await res.json();
  } catch {
    $('#updated').textContent = 'No data yet. Run the "Update panel" workflow on GitHub, or "npm run fetch" locally.';
    return;
  }
  renderHeader();
  renderKpis(state.data.projects);
  render();
  setInterval(renderHeader, 60_000);
}

main();
