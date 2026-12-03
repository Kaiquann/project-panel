// Shared by the panel page and the Node scripts, so every place uses the same rules.
export const DAY = 86_400_000;

// Status comes from the last push. Order matters: first match wins.
export const STATUSES = [
  { key: 'active', label: 'Active', icon: '●', emoji: '🟢', maxDays: 7, hint: 'Pushed in the last 7 days' },
  { key: 'slowing', label: 'Slowing', icon: '◐', emoji: '🟡', maxDays: 30, hint: 'Last push 8 to 30 days ago' },
  { key: 'quiet', label: 'Quiet', icon: '○', emoji: '🟠', maxDays: 90, hint: 'Last push 31 to 90 days ago' },
  { key: 'dormant', label: 'Dormant', icon: '◌', emoji: '⚪', maxDays: Infinity, hint: 'No push for over 90 days' },
];
export const ARCHIVED = { key: 'archived', label: 'Archived', icon: '■', emoji: '⬛', hint: 'Archived on GitHub' };
export const ERROR = { key: 'error', label: 'No access', icon: '!', emoji: '❗', hint: 'Could not read this repo' };

export function statusOf(p, now = Date.now()) {
  if (p.error) return ERROR;
  if (p.archived) return ARCHIVED;
  const days = (now - new Date(p.pushedAt)) / DAY;
  return STATUSES.find((s) => days <= s.maxDays);
}
