// What the user has: early access, the gift for those who came early, trial, Pro
// or the free version. Pure logic; background/license.js stores the key and
// talks to Gumroad.
//
// Free: everything, with one click to put windows back. Pro: the same, without
// the click (automatic), plus layouts that open when a set of screens connects.
const WLM_PRO = (() => {
  const i18n = typeof require === 'function' ? require('./i18n.js') : I18N;
  const t = i18n.t;
  const DAY_MS = 24 * 60 * 60 * 1000;

  function forSale(config) {
    return Boolean(config.checkoutUrl && config.productId);
  }

  // The trial starts the first time windows go back by themselves, not at
  // installation: days in which nothing was plugged in would show nothing.
  function status({ config, license, early, trialStartedAt, now }) {
    if (license && license.key) return { tier: 'pro', automatic: true };
    if (!forSale(config)) return { tier: 'early', automatic: true };
    // Whoever had the extension before there was a price keeps all of it. They
    // took the risk of trying it, and nobody likes to lose what they had.
    if (early) return { tier: 'gift', automatic: true };
    if (!trialStartedAt) return { tier: 'trial', automatic: true, started: false, daysLeft: config.trialDays };
    const daysLeft = Math.ceil((trialStartedAt + config.trialDays * DAY_MS - now) / DAY_MS);
    if (daysLeft > 0) return { tier: 'trial', automatic: true, started: true, daysLeft: Math.min(daysLeft, config.trialDays) };
    return { tier: 'free', automatic: false };
  }

  // People paste keys with spaces and line breaks around them.
  function normalizeKey(raw) {
    const key = String(raw || '').replace(/\s+/g, '').toUpperCase();
    return /^[A-Z0-9-]{8,80}$/.test(key) ? key : null;
  }

  function verifyRequest(config, key) {
    return {
      url: config.verifyUrl,
      body: new URLSearchParams({ product_id: config.productId, license_key: key, increment_uses_count: 'true' }).toString(),
    };
  }

  // Reads Gumroad's answer: https://gumroad.com/api#licenses
  function readVerification(body, config) {
    if (!body || typeof body !== 'object') return { ok: false, message: t('The answer from Gumroad could not be read. Try again in a minute.') };
    if (body.success !== true) return { ok: false, message: t('This key was not recognised. Copy it again from the Gumroad email.') };
    const purchase = body.purchase || {};
    if (purchase.refunded || purchase.disputed || purchase.chargebacked) {
      return { ok: false, message: t('This purchase was refunded, so its key no longer works.') };
    }
    if (Number(body.uses) > config.maxActivations) {
      return { ok: false, message: t('This key has been activated {n} times, which is over the limit. Write to us and we will sort it out.', { n: body.uses }) };
    }
    return { ok: true, message: t('Pro is active. Thank you!') };
  }

  return { forSale, status, normalizeKey, verifyRequest, readVerification, DAY_MS };
})();

if (typeof module !== 'undefined') module.exports = WLM_PRO;
