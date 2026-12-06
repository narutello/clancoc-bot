/**
 * The CWL day-end path used to always take the "saved state" branch and tell
 * the group the bot had been offline, because the war tag it stored was always
 * null. These tests pin the three decisions that path depends on.
 */
require('./env');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolveWarTag,
  canRefetchCwlDay,
  isSameCwlDay,
  isUsableCwlSnapshot,
} = require('../services/cwlDayClose');

/** A CWL war body as the Clash API actually returns it: no `tag` field. */
const cwlWar = {
  state: 'warEnded',
  teamSize: 15,
  preparationStartTime: '20261204T100000.000Z',
  startTime: '20261205T100000.000Z',
  endTime: '20261206T100000.000Z',
  clan: { tag: '#2PP0JGV8Q', name: 'Ours', stars: 30, destructionPercentage: 88.1 },
  opponent: { tag: '#Q8V2L0YR', name: 'Enemy', stars: 27, destructionPercentage: 80.2 },
};

const savedDay = {
  is_cwl: true,
  war_tag: '#9RQL2GJ8',
  opponent_tag: '#Q8V2L0YR',
  preparation_start: '2026-12-04T10:00:00.000Z',
  start_time: '2026-12-05T10:00:00.000Z',
  state: 'inWar',
};

test('the CWL war body really has no tag of its own', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(cwlWar, 'tag'), false);
  assert.equal(resolveWarTag(cwlWar), null);
});

test('resolveWarTag prefers the league round tag for CWL', () => {
  assert.equal(resolveWarTag(cwlWar, '#9RQL2GJ8'), '#9RQL2GJ8');
});

test('resolveWarTag still uses a regular war tag when there is one', () => {
  const regular = { tag: '#8P0QR2V9', state: 'inWar' };
  assert.equal(resolveWarTag(regular), '#8P0QR2V9');
});

test('resolveWarTag refuses to store the placeholder tag', () => {
  // The league group fills unused slots with '#0'; storing it would make the
  // monitor request /clanwarleagues/wars/%230 and fail on every tick.
  assert.equal(resolveWarTag(cwlWar, '#0'), '#0');
  assert.equal(canRefetchCwlDay({ is_cwl: true, war_tag: '#0' }), false);
});

test('a CWL day with a stored tag can be refetched', () => {
  assert.equal(canRefetchCwlDay(savedDay), true);
});

test('a CWL day saved without a tag cannot be refetched', () => {
  assert.equal(canRefetchCwlDay({ ...savedDay, war_tag: null }), false);
});

test('a regular war is never refetched through the CWL path', () => {
  assert.equal(canRefetchCwlDay({ ...savedDay, is_cwl: false }), false);
});

test('a missing saved row cannot be refetched', () => {
  assert.equal(canRefetchCwlDay(null), false);
});

test('the refetched war is recognised as the same day', () => {
  assert.equal(isSameCwlDay(cwlWar, savedDay), true);
});

test('a different opponent is not the same day', () => {
  const other = { ...cwlWar, opponent: { ...cwlWar.opponent, tag: '#AAAAAAA' } };
  assert.equal(isSameCwlDay(other, savedDay), false);
});

test('the same opponent on a different day is not the same day', () => {
  // CWL can meet the same clan again in a later round; only the start time
  // separates the two wars.
  const later = { ...cwlWar, preparationStartTime: '20261205T100000.000Z' };
  assert.equal(isSameCwlDay(later, savedDay), false);
});

test('a war with no opponent tag cannot be matched', () => {
  assert.equal(isSameCwlDay({ ...cwlWar, opponent: {} }, savedDay), false);
});

test('a notInWar snapshot is never used in place of a real day', () => {
  assert.equal(isUsableCwlSnapshot({ ...cwlWar, state: 'notInWar' }, savedDay), false);
  assert.equal(isUsableCwlSnapshot(null, savedDay), false);
});

test('a matching warEnded snapshot is usable', () => {
  assert.equal(isUsableCwlSnapshot(cwlWar, savedDay), true);
});

test('the saved day survives a string timestamp round-trip', () => {
  // Postgres hands back a Date or an ISO string; the Clash API uses
  // 20261204T100000.000Z. Both must compare equal or the refetch is rejected.
  const asDate = { ...savedDay, preparation_start: new Date('2026-12-04T10:00:00.000Z') };
  assert.equal(isSameCwlDay(cwlWar, asDate), true);
});
