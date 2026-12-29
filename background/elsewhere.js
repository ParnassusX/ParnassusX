// Layouts opened from elsewhere: an address, for bookmarks and other programs (open.html),
// "sash" in the address bar, and the clock. Loaded by background.js.
//
// chrome.storage.local.codes  { code: name of the layout }, see getLinks()

// ---- An address ----------------------------------------------------------

// Chrome may have been started by this very link: then its windows of the last time are
// still coming back, and the layout would open their pages a second time.
async function settled() {
  await pause(300); // the timer of a browser that has just started may not be there yet
  while (settleTimer) await pause(200);
  await screenQueue;
}

const CODE = /^[0-9a-f]{8}$/;

// what: the code of a layout, or its name for who writes the address by hand. Chrome opens
// an address in the profile used last, which may be another one, with its own layouts.
// Nothing is ever closed: a link may be opened by a program, with nobody watching.
async function openByLink(what) {
  await settled();
  const { codes = {}, presets = {} } = await chrome.storage.local.get(['codes', 'presets']);
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const name = has(codes, what) ? codes[what] : what;
  if (!has(presets, name) && CODE.test(what)) return { success: false, message: t('This address is for a layout that is not here: deleted, or of another Chrome profile.') };
  return applyPreset(name, { behavior: 'arrange' });
}

// The code of every layout. Letters and digits only: in a .bat file or in a scheduled task
// a name such as "Inizio%20giornata" would not arrive whole. And it stays the same when the
// layout is renamed.
function getLinks() {
  return serialized(async () => {
    const { presets = {}, codes = {} } = await chrome.storage.local.get(['presets', 'codes']);
    const known = new Map(Object.entries(codes).map(([code, name]) => [name, code]));
    for (const name of Object.keys(presets)) {
      if (known.has(name)) continue;
      const code = crypto.randomUUID().slice(0, 8);
      codes[code] = name;
      known.set(name, code);
    }
    await chrome.storage.local.set({ codes });
    return { links: Object.keys(presets).sort().map(name => ({ name, code: known.get(name) })) };
  });
}

function renameLink(from, to) {
  return serialized(async () => {
    const { codes = {} } = await chrome.storage.local.get('codes');
    await chrome.storage.local.set({ codes: Object.fromEntries(Object.entries(codes).map(([code, name]) => [code, name === from ? to : name])) });
  });
}

// ---- The address bar: "sash", a space, the name of a layout --------------

const escapeXml = text => text.replace(/[<>&'"]/g, character => `&#${character.charCodeAt(0)};`);

async function suggestLayouts(text) {
  if (!await hasConsent()) return [];
  const presets = await getPresets();
  return WLM.searchPresets(presets, text).slice(0, 8)
    .map(name => ({ content: name, description: `${escapeXml(name)} <dim>${escapeXml(WLM.compactSummary(presets[name]))}</dim>` }));
}

async function openFromAddressBar(text) {
  if (!await hasConsent()) return askForConsent();
  const presets = await getPresets();
  const wanted = text.trim().toLowerCase();
  const name = Object.keys(presets).find(candidate => candidate.toLowerCase() === wanted) || WLM.searchPresets(presets, text)[0];
  const result = name && wanted ? await applyPreset(name, { keepWindowId: await windowInUse() }) : { success: false, message: t('No layout is called "{name}".', { name: text.trim() }) };
  if (!result.success) await sayInPopup(result.message);
}

if (chrome.omnibox) {
  chrome.omnibox.setDefaultSuggestion({ description: escapeXml(t('Open a layout: write its name')) });
  chrome.omnibox.onInputChanged.addListener((text, suggest) => { suggestLayouts(text).then(suggest, () => suggest([])); });
  chrome.omnibox.onInputEntered.addListener((text) => { openFromAddressBar(text).catch(error => console.error('Address bar:', error.message)); });
}

// ---- The clock -----------------------------------------------------------

// One alarm, for the next layout that has a time (`when`, see lib/layout.js). It is set
// again whenever the layouts change and every time the worker starts: Chrome may drop
// alarms when it closes.
const CLOCK = 'layouts';
const LATE_MS = 60 * 60 * 1000; // the computer was asleep: after an hour the moment has passed

async function setClock() {
  const next = WLM.nextTime(await getPresets(), Date.now());
  const alarm = await chrome.alarms.get(CLOCK);
  if (!next) return alarm && chrome.alarms.clear(CLOCK);
  if (!alarm || alarm.scheduledTime !== next.at) await chrome.alarms.create(CLOCK, { when: next.at });
}

// Gently, because nobody has asked for it now: what is minimized stays so, nothing is
// closed. While a window is in full screen, for a presentation or a video, it waits.
async function onTheHour(at) {
  if (await hasConsent() && Date.now() - at < LATE_MS) {
    await settled();
    if ((await movableWindows()).some(win => win.state === 'fullscreen')) await chrome.alarms.create(`${CLOCK} ${at}`, { delayInMinutes: 3 });
    else for (const name of WLM.dueAt(await getPresets(), at)) await applyPreset(name, { behavior: 'arrange', gentle: true });
  }
  await setClock();
}

chrome.alarms.onAlarm.addListener(({ name, scheduledTime }) => {
  const [clock, at] = name.split(' ');
  if (clock === CLOCK) onTheHour(Number(at) || scheduledTime).catch(error => console.error('Clock:', error.message));
});
chrome.storage.local.onChanged.addListener(({ presets }) => { if (presets) setClock().catch(() => {}); });
setClock().catch(() => {});
