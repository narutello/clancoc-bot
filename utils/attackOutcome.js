const { t } = require('./i18n');

/** Display destruction for the attack card (whole percent when possible). */
function formatAttackDest(destructionPercentage) {
  if (destructionPercentage == null || destructionPercentage === '') return null;
  const n = Number(destructionPercentage);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  return Math.abs(n - rounded) < 1e-9 ? String(rounded) : n.toFixed(1);
}

/**
 * Closing line for a new-attack notification.
 * Only this line changes with stars + destruction; the rest of the card is fixed.
 */
function attackOutcomeFooter(stars, destPct, lang) {
  const s = Number(stars) || 0;
  const d = destPct == null ? null : Number(destPct);

  if (s >= 3) {
    return t('notify.attack_footer_3', { lng: lang });
  }
  if (s === 2) {
    if (d != null && d >= 90) {
      return t('notify.attack_footer_2_high', { lng: lang });
    }
    if (d != null && d >= 70) {
      return t('notify.attack_footer_2_mid', { lng: lang });
    }
    return t('notify.attack_footer_2_low', { lng: lang });
  }
  if (s === 1) {
    if (d != null && d >= 50) {
      return t('notify.attack_footer_1_high', { lng: lang });
    }
    return t('notify.attack_footer_1_low', { lng: lang });
  }
  return t('notify.attack_footer_0', { lng: lang });
}

module.exports = {
  formatAttackDest,
  attackOutcomeFooter,
};
