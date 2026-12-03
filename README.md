# Project panel

A private dashboard for my GitHub projects. It shows how many projects I have, which are active or
going quiet, and for each one: last push, last commit, commits per week (12 weeks), total commits,
open issues and pull requests, and the latest release.

It refreshes itself every hour with GitHub Actions and is hosted on GitHub Pages. No source code from
the tracked repos is read, only their metadata and commit history.

## Add or remove a project

Edit [`projects.json`](projects.json) and push. Use the repo name, or `owner/repo` for a repo that is
not under `owner`:

```json
{
  "title": "Project panel",
  "owner": "Kaiquann",
  "projects": ["Filora", "KAI", "some-org/other-repo"]
}
```

The panel rebuilds on every push to `main`, so the new project shows up within a couple of minutes.

## Put a project on my profile and portfolio

Turn the entry into an object with `"live": true`:

```json
{
  "repo": "Epiread",
  "name": "EpiRead",
  "live": true,
  "url": "https://epiread.onrender.com",
  "summary": "A full-stack ebook platform for publishing, discovering, and reading digital books.",
  "portfolioPage": "epiread"
}
```

| Field | Meaning |
|---|---|
| `name` | Display name (optional, defaults to the repo name) |
| `url` | Where people can try it (optional, defaults to the repo's Website) |
| `summary` | One line about it (optional, defaults to the repo description) |
| `portfolioPage` | Slug of its hand-written page on kleft.me, if it has one (`/projects/<slug>`) |

After the next refresh:

- **GitHub profile**: the project appears in the *Live projects* table, with its status and last
  update. Only the part between `<!-- live-projects:start -->` and `<!-- live-projects:end -->` in
  the profile README is rewritten, and only when something changed.
- **Portfolio (kleft.me)**: the project appears as a card under *More projects* on the home page,
  unless it already has its own page there. The portfolio reads
  `https://kaiquann.github.io/project-panel/data/live.json` and caches it for 10 minutes
  (`live-projects.php` in the portfolio repo).

`live.json` is public. It holds only what is shown on the profile and portfolio: no commit messages,
and no repo link for private repos.

## Status

Status comes from the last push to any branch:

| Status  | Last push        |
|---------|------------------|
| Active  | within 7 days    |
| Slowing | 8 to 30 days     |
| Quiet   | 31 to 90 days    |
| Dormant | over 90 days     |

Archived repos show as **Archived**; repos the token cannot read show as **No access**.
The day limits live in `STATUSES` at the top of [`site/app.js`](site/app.js).

## Refresh

- Automatic: every hour (`.github/workflows/update.yml`).
- Now: press **Refresh now** on the panel, then **Run workflow** on the GitHub page that opens.

## One-time setup

The workflow needs a token that can read the private repos:

1. Create a fine-grained token at <https://github.com/settings/personal-access-tokens/new>
   - Repository access: **All repositories** (or pick the ones in `projects.json`)
   - Permissions: **Contents: Read**, **Issues: Read**, **Pull requests: Read** (Metadata: Read is added automatically)
2. In this repo: **Settings → Secrets and variables → Actions → New repository secret**,
   name `PANEL_TOKEN`, paste the token.
3. **Actions → Update panel → Run workflow**.

Without `PANEL_TOKEN` only public repos load; private ones show as "No access".

To let it update the profile README, add a second token:

1. Create another fine-grained token: Repository access **Only select repositories → Kaiquann/Kaiquann**,
   permission **Contents: Read and write**.
2. Save it as the repository secret `PROFILE_TOKEN`.

Without `PROFILE_TOKEN` the panel and portfolio still update; the profile step is skipped.

## Run locally

```powershell
$env:GH_TOKEN = gh auth token
npm run fetch   # writes site/data/status.json
npm run dev     # http://localhost:4173
node scripts/update-profile.mjs ..\Kaiquann\README.md   # preview the profile section in a local clone
```
