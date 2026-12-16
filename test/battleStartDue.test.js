const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isBattleStartDue,
  BATTLE_START_GRACE_MS,
} = require('../services/battleStartDue');

function clashIso(ms) {
  const d = new Date(ms);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}.000Z`
  );
}

test('isBattleStartDue: false when not preparation', () => {
  const start = clashIso(Date.now() - 5 * 60 * 1000);
  assert.equal(isBattleStartDue({ state: 'inWar', startTime: start }), false);
  assert.equal(isBattleStartDue({ state: 'warEnded', startTime: start }), false);
  assert.equal(isBattleStartDue(null), false);
});

test('isBattleStartDue: false before start + grace', () => {
  const start = clashIso(Date.now() + 10 * 60 * 1000);
  assert.equal(
    isBattleStartDue({ state: 'preparation', startTime: start }),
    false
  );
});

test('isBattleStartDue: false in grace window after start', () => {
  const start = clashIso(Date.now() - 20 * 1000);
  assert.equal(
    isBattleStartDue({ state: 'preparation', startTime: start }),
    false
  );
});

test('isBattleStartDue: true after grace', () => {
  const start = clashIso(Date.now() - (BATTLE_START_GRACE_MS + 5 * 1000));
  assert.equal(
    isBattleStartDue({ state: 'preparation', startTime: start }),
    true
  );
});

test('isBattleStartDue: false without startTime', () => {
  assert.equal(isBattleStartDue({ state: 'preparation' }), false);
});
