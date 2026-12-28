// Nothing is remembered and no window is moved until the user has agreed to what
// the extension keeps. The Chrome Web Store asks for this, before any use of the
// data and inside the extension. The question is on the welcome page and, until it
// is answered, in the popup and the side panel (UI.ready in lib/ui.js).
// Loaded by background.js.
//
// chrome.storage.local.consent  { notice, at }

// The version of the notice. Raise it when the notice says something new:
// everyone is asked again.
const NOTICE = 1;

async function hasConsent() {
  const { consent } = await chrome.storage.local.get('consent');
  return Boolean(consent) && consent.notice >= NOTICE;
}

async function agree() {
  await chrome.storage.local.set({ consent: { notice: NOTICE, at: Date.now() } });
  await Promise.all([noteEarlyUser(), setBadge('')]);
  captureSoon(); // from now on this set of screens is remembered
  return { success: true, message: '' };
}

const askForConsent = () => chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });

// Whoever closes the welcome page without answering would think that the
// extension is at work. The icon says that something is waiting.
hasConsent().then(yes => yes || setBadge('!'));
