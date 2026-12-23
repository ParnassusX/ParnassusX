// The trial, the license key and the one request the extension ever makes: to
// Gumroad, when the user presses Activate. See lib/pro.js for the rules.

async function readLicense() {
  try {
    return await chrome.storage.sync.get({ license: null, trialStartedAt: 0 });
  } catch (error) {
    console.error('readLicense:', error.message);
    return { license: null, trialStartedAt: 0 };
  }
}

async function proStatus() {
  const { license, trialStartedAt } = await readLicense();
  return WLM_PRO.status({ config: WLM_CONFIG, license, trialStartedAt, now: Date.now() });
}

// Called when windows have been put back without a click for the first time.
async function startTrial() {
  const { license, trialStartedAt } = await readLicense();
  if (license || trialStartedAt || !WLM_PRO.forSale(WLM_CONFIG)) return;
  await chrome.storage.sync.set({ trialStartedAt: Date.now() });
}

// The page that asks has already obtained access to the Gumroad address, in the
// same click. The access is given back when the answer has arrived.
async function activateLicense(rawKey) {
  const key = WLM_PRO.normalizeKey(rawKey);
  if (!key) return { success: false, message: t('That does not look like a license key. It is in the email from Gumroad.') };
  const { url, body } = WLM_PRO.verifyRequest(WLM_CONFIG, key);
  let answer;
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    answer = await response.json();
  } catch (error) {
    return { success: false, message: t('Gumroad could not be reached. Check your connection and try again.') };
  } finally {
    chrome.permissions.remove({ origins: [`${new URL(url).origin}/*`] }).catch(() => {});
  }
  const result = WLM_PRO.readVerification(answer, WLM_CONFIG);
  if (result.ok) await chrome.storage.sync.set({ license: { key, activatedAt: Date.now() } });
  return { success: result.ok, message: result.message };
}

async function removeLicense() {
  await chrome.storage.sync.remove('license');
  return { success: true, message: t('The key was removed from this browser. It still works: you can enter it again.') };
}
