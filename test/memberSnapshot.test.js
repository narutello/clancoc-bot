/**
 * The member snapshot used to be one INSERT per player, awaited in a loop.
 * A 50-player clan therefore held a connection from the shared pool of 5 for
 * 50 sequential round trips, and the war monitor waits on that same pool.
 * These tests pin the single-statement replacement.
 */
require('./env');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  SNAPSHOT_COLUMNS,
  buildSnapshotRows,
  buildSnapshotInsert,
} = require('../services/memberSnapshot');

const member = (over = {}) => ({
  tag: '#ABC123',
  name: 'Player',
  donations: 10,
  donationsReceived: 5,
  townHallLevel: 15,
  trophies: 3000,
  ...over,
});

test('a member becomes one row in column order', () => {
  const rows = buildSnapshotRows([member()], '2026-12');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], ['2026-12', 'ABC123', 'Player', 10, 5, 15, 3000]);
});

test('the tag is normalised the same way the rest of the code normalises it', () => {
  // Leading/trailing space and a lowercase 'o' both appear in real API data.
  const rows = buildSnapshotRows([member({ tag: ' #abc123 ' })], '2026-12');
  assert.equal(rows[0][1], 'ABC123');
});

test('members without a usable tag are dropped, not written as null', () => {
  const rows = buildSnapshotRows(
    [member(), member({ tag: null }), member({ tag: '   ' }), member({ tag: '#' })],
    '2026-12'
  );
  assert.equal(rows.length, 1, 'only the member with a real tag survives');
});

test('a missing optional field falls back instead of becoming undefined', () => {
  const rows = buildSnapshotRows(
    [{ tag: '#X1', name: undefined, donations: undefined, trophies: undefined }],
    '2026-12'
  );
  assert.deepEqual(rows[0], ['2026-12', 'X1', null, 0, 0, null, 0]);
});

test('townhallLevel is accepted under either key the API uses', () => {
  const rows = buildSnapshotRows(
    [member({ townHallLevel: undefined, townhallLevel: 12 })],
    '2026-12'
  );
  assert.equal(rows[0][5], 12);
});

test('an empty member list yields no rows', () => {
  assert.deepEqual(buildSnapshotRows([], '2026-12'), []);
  assert.deepEqual(buildSnapshotRows(null, '2026-12'), []);
});

test('one statement is produced for many rows', () => {
  const rows = buildSnapshotRows([member(), member({ tag: '#DEF456' })], '2026-12');
  const { text, params } = buildSnapshotInsert(rows);

  assert.match(text, /^INSERT INTO member_snapshots \(/);
  // Count value groups only: `(` immediately followed by a placeholder. The
  // column list opens a parenthesis too, so a bare count of `(` is wrong.
  assert.equal(
    (text.match(/\(\$/g) || []).length,
    2,
    'exactly two placeholder groups, one per row'
  );
  assert.equal(params.length, rows.length * SNAPSHOT_COLUMNS.length);
});

test('placeholders are numbered sequentially across the whole statement', () => {
  const rows = buildSnapshotRows([member(), member({ tag: '#DEF456' })], '2026-12');
  const { text } = buildSnapshotInsert(rows);
  const width = SNAPSHOT_COLUMNS.length;

  for (let i = 1; i <= rows.length * width; i++) {
    assert.ok(text.includes(`$${i}`), `placeholder $${i} is present`);
  }
  assert.ok(!text.includes(`$${rows.length * width + 1}`), 'no extra placeholder');
});

test('params line up with the placeholders row by row', () => {
  const rows = buildSnapshotRows(
    [member({ tag: '#A1', name: 'First' }), member({ tag: '#B2', name: 'Second' })],
    '2026-12'
  );
  const { params } = buildSnapshotInsert(rows);
  const width = SNAPSHOT_COLUMNS.length;

  // $1 is the first column of row 1, $(width+1) is the first column of row 2.
  assert.equal(params[0], '2026-12');
  assert.equal(params[1], 'A1');
  assert.equal(params[width], '2026-12');
  assert.equal(params[width + 1], 'B2');
});

test('a 50-player clan produces exactly one statement', () => {
  const members = Array.from({ length: 50 }, (_, i) =>
    member({ tag: `#P${i}`, name: `Player ${i}` })
  );
  const rows = buildSnapshotRows(members, '2026-12');
  const { text, params } = buildSnapshotInsert(rows);

  assert.equal(rows.length, 50);
  assert.equal(params.length, 50 * SNAPSHOT_COLUMNS.length);
  // The whole point: one round trip, not fifty.
  assert.equal((text.match(/INSERT INTO/g) || []).length, 1);
});
