/**
 * Pure helpers for /broadcast (owner manual messaging).
 */
const TARGETS = new Set(['group', 'users']);

const TARGET_ALIASES = {
  group: 'group',
  g: 'group',
  grp: 'group',
  'گروه': 'group',
  users: 'users',
  user: 'users',
  u: 'users',
  all: 'users',
  'کاربران': 'users',
  'یوزر': 'users',
  'اعضا': 'users',
};

function normalizeTarget(raw) {
  const key = String(raw || '')
    .trim()
    .toLowerCase();
  if (!key) return null;
  const mapped = TARGET_ALIASES[key] || key;
  return TARGETS.has(mapped) ? mapped : null;
}

/**
 * Parse `/broadcast <target> <message...>` after the command token is stripped.
 * @returns {{ target: 'group'|'users', text: string } | null}
 */
function parseBroadcastArgs(rawArgs) {
  const s = String(rawArgs || '').trim();
  if (!s) return null;
  const m = s.match(/^(\S+)\s+([\s\S]+)$/);
  if (!m) return null;
  const target = normalizeTarget(m[1]);
  const text = String(m[2] || '').trim();
  if (!target || !text) return null;
  if (text.length > 4000) return null;
  return { target, text };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  TARGETS,
  normalizeTarget,
  parseBroadcastArgs,
  sleep,
};
