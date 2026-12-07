const config = require('../config');
const { getCurrentWarLeagueGroup } = require('../api/clash');
const { normalizeTag } = require('../utils/helpers');
const { getCache, setCache } = require('../utils/ttlCache');
const { singleflight } = require('../utils/singleflight');

const GROUP_TTL_MS = config.cwlGroupCacheTtlMs || 60 * 1000;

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
 * Map a CWL war tag back to its league day (1-based) using the current group.
 */
async function resolveCwlDayMeta(warTag) {
  const want = normalizeTag(warTag);
  if (!want) return null;
  let group;
  try {
    group = await getLeagueGroupCached();
  } catch {
    return null;
  }
  const rounds = group?.rounds || [];
  if (!rounds.length) return null;
  const ourTag = normalizeTag(config.clanTag);
  const totalDays = rounds.length;
  const season =
    group.season != null
      ? String(group.season)
      : `clan_${ourTag}_${totalDays}`;

  for (let i = 0; i < rounds.length; i++) {
    for (const wt of rounds[i].warTags || []) {
      if (normalizeTag(wt) === want) {
        return {
          cwlDay: i + 1,
          cwlTotalDays: totalDays,
          cwlSeason: season,
        };
      }
    }
  }
  return null;
}

module.exports = { resolveCwlDayMeta };
