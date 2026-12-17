require('./env');

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseUsersArgs,
  formatUsersTable,
  formatUsersRichHtml,
  formatUsersCsv,
  totalPages,
  PAGE_SIZE,
  displayName,
} = require('../services/usersService');
const { t } = require('../utils/i18n');
const usersCommand = require('../commands/users');
const config = require('../config');

test('parseUsersArgs list default and page', () => {
  assert.deepEqual(parseUsersArgs(''), { kind: 'list', page: 1 });
  assert.deepEqual(parseUsersArgs('3'), { kind: 'list', page: 3 });
  assert.deepEqual(parseUsersArgs('csv'), { kind: 'csv' });
});

test('parseUsersArgs msg requires id and text', () => {
  assert.equal(parseUsersArgs('msg').kind, 'usage');
  assert.equal(parseUsersArgs('msg 123').kind, 'usage');
  assert.deepEqual(parseUsersArgs('msg 123456789 hello world'), {
    kind: 'msg',
    telegramId: 123456789,
    text: 'hello world',
  });
});

test('formatUsersTable is stable monospace', () => {
  const table = formatUsersTable(
    [
      {
        telegram_id: 111,
        username: 'ali',
        first_name: 'Ali',
        last_name: null,
        links: 2,
      },
    ],
    0
  );
  assert.match(table, /@ali/);
  assert.match(table, /111/);
  assert.match(table, /2/);
});

test('formatUsersRichHtml builds native Telegram table HTML', () => {
  const html = formatUsersRichHtml(
    [
      {
        telegram_id: 111,
        username: 'ali',
        first_name: 'Ali',
        last_name: null,
        links: 2,
      },
    ],
    0,
    { caption: 'page 1' }
  );
  assert.match(html, /<table bordered striped compact>/);
  assert.match(html, /<th/);
  assert.match(html, /@ali/);
  assert.match(html, /111/);
  assert.match(html, /<caption>page 1<\/caption>/);
});

test('formatUsersCsv has header and row', () => {
  const csv = formatUsersCsv([
    {
      telegram_id: 1,
      username: 'x',
      first_name: 'A',
      last_name: 'B',
      links: 0,
    },
  ]);
  assert.match(csv, /^telegram_id,/);
  assert.match(csv, /1,x,A,B,0/);
});

test('totalPages edge cases', () => {
  assert.equal(totalPages(0), 1);
  assert.equal(totalPages(PAGE_SIZE), 1);
  assert.equal(totalPages(PAGE_SIZE + 1), 2);
});

test('displayName prefers username', () => {
  assert.equal(displayName({ username: 'foo' }), '@foo');
  assert.equal(displayName({ first_name: 'A', last_name: 'B' }), 'A B');
  assert.equal(displayName({}), '—');
});

test('users locale keys exist', () => {
  for (const lang of ['fa', 'en']) {
    for (const key of [
      'users.owner_only',
      'users.usage',
      'users.header',
      'users.empty',
      'users.dm_preview',
      'users.dm_done',
    ]) {
      assert.notEqual(t(key, { lng: lang }), key, `missing ${lang} ${key}`);
    }
  }
});

test('/users rejects non-owners', async () => {
  let sent = null;
  const ctx = {
    from: { id: Number(config.ownerTelegramId) + 1 },
    t: (k) => t(k, { lng: 'fa' }),
    message: { text: '/users' },
    reply: async (text) => {
      sent = text;
    },
  };
  await usersCommand(ctx);
  assert.match(String(sent), /مالک|owner/i);
});
