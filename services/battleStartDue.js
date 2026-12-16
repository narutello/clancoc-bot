/**
 * Schedule-based battle start (CWL + regular).
 * Clash often keeps state on "preparation" past startTime; we still announce
 * after a short grace so the group is not silent for hours.
 */
const { parseClashTime } = require('../utils/helpers');

/** Announce this long after official startTime while API may still say preparation. */
const BATTLE_START_GRACE_MS = 60 * 1000;

/**
 * True when preparation has passed startTime by BATTLE_START_GRACE_MS.
 * Callers also announce when state === 'inWar'; claim() dedupes the two paths.
 */
function isBattleStartDue(war) {
  if (!war || war.state !== 'preparation') return false;
  const start = parseClashTime(war.startTime);
  if (!start) return false;
  return Date.now() >= start.getTime() + BATTLE_START_GRACE_MS;
}

module.exports = {
  BATTLE_START_GRACE_MS,
  isBattleStartDue,
};
