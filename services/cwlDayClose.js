/**
 * Pure war-monitor helpers, kept free of Postgres and Telegram so they can be
 * tested directly.
 *
 * These exist because of a real production bug: the CWL war body returned by
 * /clanwarleagues/wars/{warTag} has no `tag` field of its own — only the league
 * group's round knows which war is which. The monitor stored `war.tag`, which
 * for CWL is always undefined, so `war_tag` in the database was always null and
 * the "refetch the finished day from the API" path could never run. Every CWL
 * day end fell back to saved state and told the group the bot had been offline.
 */
const { normalizeTag, parseClashTime } = require('../utils/helpers');

/**
 * The war tag to persist for a monitor tick.
 *
 * Regular wars carry their own tag. CWL wars do not: the tag comes from the
 * league round that produced them.
 */
function resolveWarTag(war, cwlWarTag = null) {
  if (cwlWarTag) return String(cwlWarTag);
  if (war && war.tag) return String(war.tag);
  return null;
}

/**
 * Whether a saved CWL day can be closed by refetching it from the API.
 *
 * A day can only be refetched when we stored a real war tag. Without one there
 * is nothing to request and the caller must use the saved snapshot.
 */
function canRefetchCwlDay(last) {
  if (!last || !last.is_cwl) return false;
  const tag = last.war_tag;
  if (!tag) return false;
  const clean = normalizeTag(tag);
  return Boolean(clean) && clean !== '0';
}

/**
 * Whether a fetched CWL war belongs to the saved day.
 *
 * The refetch is only a valid replacement for the saved snapshot when it is the
 * same matchup. Opponent tag plus start time is the same key the monitor uses to
 * detect day transitions, so the two cannot disagree.
 */
function isSameCwlDay(war, last) {
  if (!war || !last || !last.opponent_tag) return false;
  const warOpp = normalizeTag(war.opponent?.tag);
  const savedOpp = normalizeTag(last.opponent_tag);
  if (!warOpp || warOpp !== savedOpp) return false;

  const warStart = parseClashTime(war.preparationStartTime || war.startTime);
  const savedStart = parseClashTime(last.preparation_start || last.start_time);
  if (!warStart || !savedStart) return false;
  return warStart.getTime() === savedStart.getTime();
}

/** True when the API snapshot is usable in place of the saved day. */
function isUsableCwlSnapshot(war, last) {
  if (!war || !war.state || war.state === 'notInWar') return false;
  return isSameCwlDay(war, last);
}

module.exports = {
  resolveWarTag,
  canRefetchCwlDay,
  isSameCwlDay,
  isUsableCwlSnapshot,
};
