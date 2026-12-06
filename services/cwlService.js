const {
  getCurrentWarLeagueGroup,
  getCwlWar,
} = require('../api/clash');
const { normalizeTag, stripEmojis } = require('../utils/helpers');
const config = require('../config');
const { getCache, setCache } = require('../utils/ttlCache');
const { singleflight } = require('../utils/singleflight');

/** Short TTL — monitor polls ~30s near transitions; stay under that. */
const FIND_TTL_MS = config.cwlFindCacheTtlMs || 25 * 1000;
const WAR_TTL_MS = config.cwlWarCacheTtlMs || 20 * 1000;
const GROUP_TTL_MS = config.cwlGroupCacheTtlMs || 60 * 1000;

async function fetchCwlWarSafe(warTag) {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await getCwlWar(warTag);
    } catch (err) {
      lastErr = err;
      if (err && (err.isNotFound || err.status === 404)) throw err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
        continue;
      }
    }
  }
  throw lastErr;
}

/** Cached CWL war body (per tag) to cut repeat polls. */
async function fetchCwlWarCached(warTag) {
  const key = `cwlWar:${normalizeTag(warTag) || warTag}`;
  const hit = getCache(key);
  if (hit !== null) return hit;

  return singleflight(key, async () => {
    const again = getCache(key);
    if (again !== null) return again;
    const war = await fetchCwlWarSafe(warTag);
    setCache(key, war, WAR_TTL_MS);
    return war;
  });
}

async function getLeagueGroupCached() {
  const key = `cwlGroup:${normalizeTag(config.clanTag)}`;
  const hit = getCache(key);
  if (hit !== null) return hit;

  return singleflight(key, async () => {
    const again = getCache(key);
    if (again !== null) return again;
    const group = await getCurrentWarLeagueGroup();
    setCache(key, group, GROUP_TTL_MS);
    return group;
  });
}

/**
 * Resolve our CWL war.
 * Important: while day N is inWar, day N+1 is often already in preparation.
 * Never return preparation if any of our wars is still inWar.
 */
async function findOurCwlWarUncached() {
  let group;
  try {
    group = await getLeagueGroupCached();
  } catch (err) {
    if (err.isNotFound || err.status === 404) return null;
    throw err;
  }

  const rounds = group?.rounds || [];
  if (!rounds.length) return null;

  const ourTag = normalizeTag(config.clanTag);
  const totalDays = rounds.length;
  const season =
    group.season != null
      ? String(group.season)
      : `clan_${ourTag}_${totalDays}`;

  let prepResult = null;
  let endedFallback = null;

  // Newest day first for prep/ended fallbacks; still scan older days for inWar.
  for (let i = rounds.length - 1; i >= 0; i--) {
    const day = i + 1;
    const warTags = rounds[i].warTags || [];

    for (const warTag of warTags) {
      if (!warTag || warTag === '#0') continue;

      try {
        const war = await fetchCwlWarCached(warTag);
        const clanTag = normalizeTag(war.clan?.tag);
        const oppTag = normalizeTag(war.opponent?.tag);
        if (clanTag !== ourTag && oppTag !== ourTag) continue;

        if (oppTag === ourTag) {
          const tmp = war.clan;
          war.clan = war.opponent;
          war.opponent = tmp;
        }

        if (!war.state || war.state === 'notInWar') continue;

        const result = {
          war,
          isCwl: true,
          cwlDay: day,
          cwlTotalDays: totalDays,
          cwlSeason: season,
          groupState: group.state || null,
          // The CWL war body has no `tag` of its own — only the league group's
          // round tells us which war this is. Carry it so callers can refetch
          // this exact war later instead of falling back to saved state.
          warTag,
        };

        // Active battle always wins over next-day preparation
        if (war.state === 'inWar') {
          return result;
        }

        if (war.state === 'preparation') {
          if (!prepResult) prepResult = result;
          continue;
        }

        if (war.state === 'warEnded') {
          if (!endedFallback || day >= endedFallback.cwlDay) {
            endedFallback = result;
          }
        }
      } catch (_) {
        continue;
      }
    }
  }

  return prepResult || endedFallback;
}

/**
 * Find our active (or latest ended) CWL war.
 * Result is TTL-cached including null (not in CWL) via wrapper object.
 */
async function findOurCwlWar() {
  const cacheKey = `findOurCwl:${normalizeTag(config.clanTag)}`;
  const cached = getCache(cacheKey);
  if (cached !== null && Object.prototype.hasOwnProperty.call(cached, 'result')) {
    return cached.result;
  }

  return singleflight(cacheKey, async () => {
    const again = getCache(cacheKey);
    if (again !== null && Object.prototype.hasOwnProperty.call(again, 'result')) {
      return again.result;
    }
    const result = await findOurCwlWarUncached();
    setCache(cacheKey, { result }, FIND_TTL_MS);
    return result;
  });
}

async function isInCwl() {
  try {
    const found = await findOurCwlWar();
    return Boolean(found && found.war);
  } catch {
    return false;
  }
}

function formatCwlDayLabel(cwlDay, cwlTotalDays, lang = 'fa') {
  if (!cwlDay || !cwlTotalDays) return '';
  const { t } = require('../utils/i18n');
  return t('cwl.day_label', { lng: lang, day: cwlDay, total: cwlTotalDays });
}

function buildCwlLeagueKey(season) {
  return `cwl_league_${normalizeTag(String(season || 'unknown'))}`;
}

function decideWarWinner(a, b) {
  const as = a.stars || 0;
  const bs = b.stars || 0;
  if (as > bs) return 'a';
  if (bs > as) return 'b';
  const ad = a.destructionPercentage || 0;
  const bd = b.destructionPercentage || 0;
  if (ad > bd) return 'a';
  if (bd > ad) return 'b';
  return null;
}

async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;

  async function run() {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await worker(items[i], i);
    }
  }

  const n = Math.max(1, Math.min(concurrency || 3, items.length || 1));
  await Promise.all(Array.from({ length: n }, () => run()));
  return results;
}

function memberAttackStars(member) {
  return (member.attacks || []).reduce((sum, a) => sum + (a.stars || 0), 0);
}

async function computeCwlStandings() {
  let group;
  try {
    group = await getLeagueGroupCached();
  } catch (err) {
    if (err.isNotFound || err.status === 404) return null;
    throw err;
  }

  const clans = group?.clans || [];
  const rounds = group?.rounds || [];
  if (!clans.length || !rounds.length) return null;

  const ourTag = normalizeTag(config.clanTag);
  const byTag = new Map();
  /** @type {Map<string, { stars: number, name: string }>} */
  const ourPlayerStats = new Map();

  for (const c of clans) {
    const tag = normalizeTag(c.tag);
    if (!tag) continue;
    byTag.set(tag, {
      tag,
      name: stripEmojis(c.name || tag) || tag,
      stars: 0,
      attackStars: 0,
      bonusStars: 0,
      destruction: 0,
      wars: 0,
      wins: 0,
      isOurs: tag === ourTag,
    });
  }

  const warTags = [];
  const seen = new Set();
  for (const round of rounds) {
    for (const warTag of round.warTags || []) {
      if (!warTag || warTag === '#0') continue;
      const key = String(warTag);
      if (seen.has(key)) continue;
      seen.add(key);
      warTags.push(warTag);
    }
  }

  const concurrency = config.cwlStandingsConcurrency || 3;
  const wars = await mapPool(warTags, concurrency, async (warTag) => {
    try {
      return await fetchCwlWarCached(warTag);
    } catch {
      return null;
    }
  });

  let warsCounted = 0;
  let activeWars = 0;
  let ourWarsEnded = 0;
  let ourWarsTotal = 0;

  for (const war of wars) {
    if (!war || !war.state || war.state === 'notInWar') continue;

    if (war.state === 'preparation' || war.state === 'inWar') {
      activeWars += 1;
    }

    const left = war.clan || {};
    const right = war.opponent || {};
    const leftTag = normalizeTag(left.tag);
    const rightTag = normalizeTag(right.tag);
    if (!leftTag || !rightTag) continue;

    const leftRow = byTag.get(leftTag);
    const rightRow = byTag.get(rightTag);
    if (!leftRow || !rightRow) continue;

    const ls = left.stars || 0;
    const rs = right.stars || 0;
    const ld = left.destructionPercentage || 0;
    const rd = right.destructionPercentage || 0;

    leftRow.attackStars += ls;
    rightRow.attackStars += rs;
    leftRow.destruction += ld;
    rightRow.destruction += rd;
    leftRow.wars += 1;
    rightRow.wars += 1;

    let ourSide = null;
    if (leftTag === ourTag) ourSide = left;
    else if (rightTag === ourTag) ourSide = right;

    if (ourSide) {
      ourWarsTotal += 1;
      if (war.state === 'warEnded') ourWarsEnded += 1;

      for (const m of ourSide.members || []) {
        const mt = normalizeTag(m.tag);
        if (!mt) continue;
        const gained = memberAttackStars(m);
        const prev = ourPlayerStats.get(mt) || { stars: 0, name: m.name || mt };
        ourPlayerStats.set(mt, {
          stars: prev.stars + gained,
          name: m.name || prev.name || mt,
        });
      }
    }

    if (war.state === 'warEnded') {
      const winner = decideWarWinner(left, right);
      if (winner === 'a') {
        leftRow.bonusStars += 10;
        leftRow.wins += 1;
      } else if (winner === 'b') {
        rightRow.bonusStars += 10;
        rightRow.wins += 1;
      }
    }

    warsCounted += 1;
  }

  for (const row of byTag.values()) {
    row.stars = row.attackStars + row.bonusStars;
  }

  const standings = Array.from(byTag.values()).sort((a, b) => {
    if (b.stars !== a.stars) return b.stars - a.stars;
    if (b.destruction !== a.destruction) return b.destruction - a.destruction;
    return a.name.localeCompare(b.name);
  });

  standings.forEach((row, i) => {
    row.rank = i + 1;
  });

  const ourRow = standings.find((r) => r.isOurs) || null;

  const ourPlayerStars = {};
  for (const [tag, info] of ourPlayerStats.entries()) {
    ourPlayerStars[tag] = { stars: info.stars, name: info.name };
  }

  return {
    season: group.season != null ? String(group.season) : null,
    state: group.state || null,
    ourTag,
    warsFetched: warTags.length,
    warsCounted,
    activeWars,
    ourWarsTotal,
    ourWarsEnded,
    totalDays: rounds.length,
    standings,
    ourRow,
    ourPlayerStars,
    fetchedAt: Date.now(),
  };
}

async function getCwlStandings({ forceFresh = false } = {}) {
  const cacheKey = `cwlStandings:${config.clanTag}`;
  if (!forceFresh) {
    const cached = getCache(cacheKey);
    if (cached !== null) return cached;
  }

  return singleflight(cacheKey + (forceFresh ? ':fresh' : ''), async () => {
    if (!forceFresh) {
      const again = getCache(cacheKey);
      if (again !== null) return again;
    }
    const result = await computeCwlStandings();
    const ttl = config.cwlStandingsCacheTtlMs || 10 * 60 * 1000;
    setCache(cacheKey, result, ttl);
    return result;
  });
}

module.exports = {
  findOurCwlWar,
  isInCwl,
  formatCwlDayLabel,
  buildCwlLeagueKey,
  getCwlStandings,
  computeCwlStandings,
};
