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
  assert.equal(normalizeTarget('\u06af\u0631\u0648\u0647'), 'group');
  assert.equal(normalizeTarget('users'), 'users');
  assert.equal(normalizeTarget('\u06a9\u0627\u0631\u0628\u0631\u0627\u0646'), 'users');
  assert.equal(normalizeTarget('nope'), null);
});

test('parseBroadcastArgs requires target and non-empty text', () => {
  assert.equal(parseBroadcastArgs(''), null);
  assert.equal(parseBroadcastArgs('group'), null);
  assert.deepEqual(parseBroadcastArgs('group hello world'), {
    target: 'group',
    text: 'hello world',
  });
  assert.deepEqual(parseBroadcastArgs('\u06a9\u0627\u0631\u0628\u0631\u0627\u0646 \u0633\u0644\u0627\u0645'), {
    target: 'users',
    text: '\u0633\u0644\u0627\u0645',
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
  assert.match(String(sent), /\u0645\u0627\u0644\u06a9|owner/i);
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

test('extractFromReply reads text and media', () => {
  const { _extractFromReply, _payloadPreviewLabel } = require('../commands/broadcast');
  assert.equal(_extractFromReply(null), null);
  assert.deepEqual(
    _extractFromReply({ text: 'hello', chat: { id: 1 }, message_id: 2 }),
    { kind: 'text', text: 'hello' }
  );
  assert.deepEqual(
    _extractFromReply({
      animation: { file_id: 'x' },
      caption: 'cap',
      chat: { id: 10 },
      message_id: 20,
    }),
    {
      kind: 'copy',
      fromChatId: 10,
      messageId: 20,
      mediaType: 'animation',
      caption: 'cap',
    }
  );
  assert.deepEqual(
    _extractFromReply({
      photo: [{ file_id: 'p' }],
      chat: { id: 3 },
      message_id: 4,
    }),
    {
      kind: 'copy',
      fromChatId: 3,
      messageId: 4,
      mediaType: 'photo',
      caption: '',
    }
  );
  assert.match(_payloadPreviewLabel({ kind: 'copy', mediaType: 'video', caption: '' }), /Video/);
  assert.match(
    _payloadPreviewLabel({ kind: 'copy', mediaType: 'animation', caption: 'hi' }),
    /GIF/
  );
});
