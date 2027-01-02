// The windows that Chrome has not reopened. Chrome lists what was closed lately, also after
// it was closed itself: every window with its pages, their history and its place. With one
// more permission, asked only when the user wants the windows back, Sash opens from that
// list those it misses, and no others. Which they are: cameBack() and findClosed() in
// lib/screens.js. Loaded by background.js.
//
// chrome.storage.local.reopen         true: at every start, without being asked
// chrome.storage.session.reopenAsked  { at, always } while Chrome's question is open

const LIST = { permissions: ['sessions'] };
const mayReadList = () => chrome.permissions.contains(LIST);
const REOPEN_ANSWER_MS = 5 * 60 * 1000;

async function reopening() {
  const { reopen } = await chrome.storage.local.get('reopen');
  const allowed = await mayReadList();
  return { allowed, always: allowed && reopen === true };
}
const reopensByItself = async () => (await reopening()).always && (await proStatus()).automatic;

// Opens the windows of state.missing and gives each the identity it had, so that the rest
// puts it in its place. Runs in the screen queue. Returns the ids of the windows.
async function openMissing({ memory, state }) {
  const entries = await chrome.sessions.getRecentlyClosed();
  // Older versions list a window with one tab as a tab.
  const closed = entries.map(({ lastModified, window, tab }) => ({ id: (window || tab).sessionId, at: lastModified, tabs: window ? window.tabs || [] : [tab] }));
  const found = WLM_SCREENS.findClosed(memory, state.missing.tokens, closed);
  const opened = [];
  // The one closed last is opened last, so it ends in front.
  for (const [token, id] of [...found].sort(([, a], [, b]) => closed.findIndex(one => one.id === b) - closed.findIndex(one => one.id === a))) {
    const { window, tab } = await chrome.sessions.restore(id).catch(() => ({}));
    const windowId = window ? window.id : tab ? await alone(tab) : null;
    if (windowId === null) continue;
    state.ids[windowId] = token;
    opened.push(windowId);
  }
  const back = new Set(opened.map(id => state.ids[id]));
  const tokens = state.missing.tokens.filter(token => !back.has(token));
  state.missing = tokens.length ? { ...state.missing, count: tokens.length, tokens } : null;
  if (opened.length) state.reopened = { count: opened.length, at: Date.now() };
  return opened;
}

// Chrome has put the tab into a window that was there.
async function alone({ id, windowId }) {
  const { tabs } = await chrome.windows.get(windowId, { populate: true });
  return tabs.length === 1 ? windowId : (await chrome.windows.create({ tabId: id })).id;
}

async function reopenWindows() {
  const response = await inScreenQueue(async () => {
    const screens = await readScreens();
    const { memory, state } = screens;
    if (!state.missing) return { success: false, message: t('Nothing to reopen.') };
    if (!await mayReadList()) return { success: false, message: t('Chrome has not allowed it.') };
    const opened = await openMissing(screens);
    await pause(300); // their pages are not there at once
    const windows = await sketchWindows();
    state.ids = WLM_SCREENS.bind(memory, state.ids, windows, newToken, Date.now());
    const { back } = WLM_SCREENS.planPutBack(memory, memory.current, windows.filter(({ id }) => opened.includes(id)), state.ids, await chrome.system.display.getInfo());
    await moveNew(back);
    await writeScreens(screens);
    await showBadge(state);
    const left = state.missing ? t('Not in Chrome\'s list any more: {windows}.', { windows: I18N.count(state.missing.count, 'window') }) : '';
    return { success: opened.length > 0, message: [opened.length ? t('Reopened: {windows}.', { windows: I18N.count(opened.length, 'window') }) : '', left].filter(Boolean).join(' ') };
  });
  captureSoon();
  return response;
}

// always: from now on at every start, without being asked. Turned off, the permission goes back.
async function setReopen(always) {
  await chrome.storage.local.set({ reopen: always });
  if (!always) await chrome.permissions.remove(LIST).catch(() => {});
  return { success: true, message: always ? t('From now on Sash reopens them by itself.') : '' };
}

// Chrome's question closes the popup: after a yes it goes on from here.
chrome.permissions.onAdded.addListener(async ({ permissions = [] }) => {
  if (!permissions.includes('sessions')) return;
  const { reopenAsked } = await chrome.storage.session.get('reopenAsked');
  await chrome.storage.session.remove('reopenAsked');
  if (!reopenAsked || Date.now() - reopenAsked.at > REOPEN_ANSWER_MS) return;
  if (reopenAsked.always) await setReopen(true);
  if ((await readScreens()).state.missing) await reopenWindows();
});
