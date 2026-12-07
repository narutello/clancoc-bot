/**
 * Pure helpers for the member-snapshot write, kept out of statsService so they
 * can be tested without Postgres.
 *
 * Why this exists: the snapshot used to issue one INSERT per clan member,
 * awaited in a loop. A clan holds up to 50 players, so that was 50 round trips
 * holding a connection from a pool of 5 that the war monitor shares. When a
 * query fell into the retry path (3 attempts x 15s connect timeout) a single
 * INSERT could cost 46s and a whole pass could take tens of minutes, starving
 * the war monitor and delaying battle-start notifications.
 *
 * One multi-row INSERT keeps the same data with a single round trip.
 */

const { normalizeTag } = require('../utils/helpers');

/** Columns written per snapshot row. */
const SNAPSHOT_COLUMNS = [
  'month_key',
  'player_tag',
  'player_name',
  'donations',
  'donations_received',
  'th_level',
  'trophies',
];

/**
 * Turn the Clash API member list into snapshot rows.
 *
 * Members without a usable tag are dropped: the column is NOT NULL and the tag
 * is the only stable identifier for a player.
 */
function buildSnapshotRows(members, monthKey) {
  const rows = [];
  for (const m of members || []) {
    const tag = normalizeTag(m && m.tag);
    if (!tag) continue;
    rows.push([
      monthKey,
      tag,
      (m && m.name) || null,
      (m && m.donations) ?? 0,
      (m && m.donationsReceived) ?? 0,
      (m && (m.townHallLevel ?? m.townhallLevel)) ?? null,
      (m && m.trophies) ?? 0,
    ]);
  }
  return rows;
}

/**
 * Build a single `INSERT ... VALUES (...), (...)` statement for the given rows.
 *
 * Returns { text, params }. Each row contributes one placeholder group, numbered
 * sequentially across the whole statement.
 */
function buildSnapshotInsert(rows) {
  const cols = SNAPSHOT_COLUMNS.join(', ');
  const width = SNAPSHOT_COLUMNS.length;
  const params = [];
  const groups = [];

  for (let r = 0; r < rows.length; r++) {
    const placeholders = [];
    for (let c = 0; c < width; c++) {
      params.push(rows[r][c]);
      placeholders.push(`$${r * width + c + 1}`);
    }
    groups.push(`(${placeholders.join(', ')})`);
  }

  return {
    text: `INSERT INTO member_snapshots (${cols}) VALUES ${groups.join(', ')}`,
    params,
  };
}

module.exports = {
  SNAPSHOT_COLUMNS,
  buildSnapshotRows,
  buildSnapshotInsert,
};
