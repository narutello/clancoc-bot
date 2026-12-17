require('./env');

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const LOCALES_DIR = path.join(__dirname, '..', 'locales');
const FILES = ['fa-extra.json', 'en-extra.json'];

/** Top-level sections that must exist in every *-extra.json locale. */
const REQUIRED_TOP_KEYS = [
  'broadcast',
  'users',
  'capital',
  'clan',
  'help',
  'joingate',
  'link',
  'link_errors',
  'loading',
  'members',
  'myaccounts',
  'notify',
  'player',
  'rate',
  'unlink',
  'unlinkall',
];

/** Nested paths that must resolve to a non-empty string. */
const REQUIRED_STRING_PATHS = [
  'player.usage',
  'help.body_war',
  'help.body_clan',
  'help.body_capital',
  'help.body_accounts',
  'help.body_report',
  'help.body_settings',
  'help.body_owner',
  'broadcast.owner_only',
  'broadcast.usage',
  'broadcast.preview',
  'broadcast.done',
  'broadcast.confirm_btn',
  'broadcast.cancel_btn',
  'users.owner_only',
  'users.usage',
  'users.header',
];

/** Reject trivially truncated files (real fa-extra is ~20KB+). */
const MIN_BYTES = 8000;

/** Help topic bodies must be real text, not stubs. */
const MIN_HELP_BODY_LEN = 80;

function loadLocale(name) {
  const filePath = path.join(LOCALES_DIR, name);
  const raw = fs.readFileSync(filePath, 'utf8');
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    assert.fail(`${name} is not valid JSON: ${err.message}`);
  }
  return { raw, data, filePath, bytes: Buffer.byteLength(raw, 'utf8') };
}

function getPath(obj, dotted) {
  return dotted.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj);
}

for (const name of FILES) {
  test(`${name} is complete and not a placeholder`, () => {
    const { raw, data, bytes } = loadLocale(name);

    assert.ok(bytes >= MIN_BYTES, `${name} is only ${bytes} bytes (min ${MIN_BYTES}) — likely truncated`);
    assert.equal(typeof data, 'object');
    assert.ok(data && !Array.isArray(data), `${name} root must be an object`);

    assert.ok(
      !/PLACEHOLDER/i.test(raw),
      `${name} contains PLACEHOLDER — refuse to ship a stub locale file`,
    );

    for (const key of REQUIRED_TOP_KEYS) {
      assert.ok(
        data[key] && typeof data[key] === 'object',
        `${name} missing top-level section: ${key}`,
      );
    }

    for (const dotted of REQUIRED_STRING_PATHS) {
      const value = getPath(data, dotted);
      assert.equal(typeof value, 'string', `${name} missing string at ${dotted}`);
      assert.ok(value.trim().length > 0, `${name} empty string at ${dotted}`);
    }

    for (const topic of ['war', 'clan', 'capital', 'accounts', 'report', 'settings', 'owner']) {
      const body = data.help[`body_${topic}`];
      assert.ok(
        typeof body === 'string' && body.length >= MIN_HELP_BODY_LEN,
        `${name} help.body_${topic} too short (${body ? body.length : 0} < ${MIN_HELP_BODY_LEN})`,
      );
      assert.ok(
        !/^placeholder$/i.test(body.trim()),
        `${name} help.body_${topic} is still the literal placeholder`,
      );
    }

    assert.match(
      data.help.body_owner,
      /\/broadcast/,
      `${name} help.body_owner must mention /broadcast`,
    );
    assert.match(
      data.help.body_owner,
      /\/users/,
      `${name} help.body_owner must mention /users`,
    );
  });
}

test('fa-extra and en-extra share the same top-level keys', () => {
  const fa = loadLocale('fa-extra.json').data;
  const en = loadLocale('en-extra.json').data;
  const faKeys = Object.keys(fa).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(
    faKeys,
    enKeys,
    `locale key parity broken:\n  fa: ${faKeys.join(',')}\n  en: ${enKeys.join(',')}`,
  );
});
