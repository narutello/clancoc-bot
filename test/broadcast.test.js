require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeTarget,
  parseBroadcastArgs,
} = require('../services/broadcastService');
const broadcastCommand = require('../commands/broadcast');
const { broadcastAction } = broadcastCommand;
const config = require('../config');
const { t } = require('../utils/i18n');

test('normalizeTarget accepts en and fa aliases', () => {
  assert.equal(normalizeTarget('group'), 'group');
  assert.equal(normalizeTarget('گروه'), 'group');
  assert.equal(normalizeTarget('users'), 'users');
  assert.equal(normalizeTarget('کاربران'), 'users');
  assert.equal(normalizeTarget('nope'), null);
});

test('parseBroadcastArgs requires target and non-empty text', () => {
  assert.equal(parseBroadcastArgs(''), null);
  assert.equal(parseBroadcastArgs('group'), null);
  assert.deepEqual(parseBroadcastArgs('group hello world'), {
    target: 'group',
    text: 'hello world',
  });
  assert.deepEqual(parseBroadcastArgs('کاربران سلام'), {
    target: 'users',
    text: 'سلام',
  });
});

test('broadcast locale keys exist in fa and en', () => {
  for (const lang of ['fa', 'en']) {
    for (const key of [
      'broadcast.owner_only',
      'broadcast.usage',
      'broadcast.preview',
      'broadcast.done',
      'broadcast.confirm_btn',
    ]) {
      assert.notEqual(t(key, { lng: lang }), key, `missing ${lang} ${key}`);
    }
  }
});

test('/broadcast rejects non-owners', async () => {
  let sent = null;
  const ctx = {
    from: { id: Number(config.ownerTelegramId) + 99 },
    t: (k) => t(k, { lng: 'fa' }),
    message: { text: '/broadcast group hi' },
    reply: async (text) => {
      sent = text;
    },
  };
  await broadcastCommand(ctx);
  assert.match(String(sent), /مالک|owner/i);
});

test('/broadcast owner with bad args gets usage', async () => {
  let sent = null;
  const ctx = {
    from: { id: Number(config.ownerTelegramId) },
    t: (k, p) => t(k, { ...(p || {}), lng: 'en' }),
    message: { text: '/broadcast' },
    reply: async (text) => {
      sent = text;
    },
  };
  await broadcastCommand(ctx);
  assert.match(String(sent), /broadcast/i);
});
