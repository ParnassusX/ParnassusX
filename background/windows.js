// Reads the windows that are open, moves them, applies a layout and undoes it.
// Loaded by background.js. What goes where is decided in lib/arrange.js.
//
// chrome.storage.local.leads  where the addresses of layouts have led, see lib/pages.js

// Layouts that open more tabs than this keep loaded only the tabs in view; the
// others are unloaded as soon as they have their page, and load again when the
// user opens them.
const LAZY_TAB_THRESHOLD = 10;
const FOLLOW_MS = 60000;   // how long the tabs of a layout are followed at most
// A page that has not moved on for this long has arrived. Teams sends to its login page,
// Maps adds where you are and Shorts picks a video some seconds after they look ready.
const SETTLED_MS = 10000;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Browser windows, pop-ups and installed web apps. In a layout the last two are
// "compact": they show one page, without tabs and address bar, and can be smaller
// than the 500 pixels Chrome wants for the others.
function movableWindows() {
  return chrome.windows.getAll({ populate: true, windowTypes: ['normal', 'popup', 'app'] });
}

// Window and tab ids only mean something until Chrome closes. This id tells
// whether a stored one is still valid.
async function browserSession() {
  const { sessionId } = await chrome.storage.session.get('sessionId');
  if (sessionId) return sessionId;
  const fresh = crypto.randomUUID();
  await chrome.storage.session.set({ sessionId: fresh });
  return fresh;
}

// ---- Capture ------------------------------------------------------------

function describeTabs(tabs) {
  const pairs = [...new Set(tabs.map(tab => tab.splitViewId).filter(id => id > -1))];
  return tabs.map(tab => ({
    url: tab.url || tab.pendingUrl,
    title: tab.title || '',
    active: tab.active === true,
    pinned: tab.pinned === true,
    ...(tab.splitViewId > -1 ? { split: pairs.indexOf(tab.splitViewId) } : {}),
  }));
}

function describeWindows(windows, displays) {
  return {
    windows: windows.map(win => ({
      left: win.left, top: win.top, width: win.width, height: win.height,
      state: win.state,
      focused: win.focused,
      displayId: WLM.getDisplayForWindow(win, displays),
      ...(win.type === 'normal' ? {} : { compact: true }),
      tabs: describeTabs(win.tabs || []),
    })),
    displays: displays.map(d => ({ id: d.id, isPrimary: d.isPrimary, bounds: d.bounds, workArea: d.workArea })),
  };
}

// Private windows are never captured: their addresses must not reach the disk.
// only: ids of the windows the user has chosen. Without it, all those in view; a minimized
// one that was chosen is saved as it is when it is open.
// leftOut: what the user may miss later, to be said when a layout is saved.
// choices: every window that could be part of the layout, for the list to choose from.
async function captureCurrentWindowLayout(only = null) {
  try {
    const [windows, displays] = await Promise.all([movableWindows(), chrome.system.display.getInfo()]);
    if (!displays || displays.length === 0) return { error: t('No display information available.') };
    const mine = windows.filter(win => !win.incognito);
    const isWeb = tab => WLM.sanitizeUrl(tab.url || tab.pendingUrl) !== null;
    const taken = mine.filter(win => (only ? only.includes(win.id) : win.state !== 'minimized'));
    const tabs = taken.flatMap(win => win.tabs);
    return {
      ...describeWindows(taken.map(win => (win.state === 'minimized' ? { ...win, state: 'normal' } : win)), displays),
      leftOut: {
        minimized: only ? 0 : mine.length - taken.length,
        files: tabs.filter(tab => (tab.url || '').startsWith('file:')).length,
        groups: new Set(tabs.map(tab => tab.groupId).filter(id => id > -1)).size,
      },
      choices: mine.filter(win => win.tabs.some(isWeb)).map(win => ({
        id: win.id, minimized: win.state === 'minimized', tabs: win.tabs.filter(isWeb).length,
        title: (win.tabs.find(tab => tab.active && isWeb(tab)) || win.tabs.find(isWeb)).title || '',
      })),
    };
  } catch (error) {
    console.error('captureCurrentWindowLayout:', error.message);
    return { error: t('Failed to capture layout: {error}', { error: error.message }) };
  }
}

// ---- Moving windows -----------------------------------------------------

// A maximized window is shrunk, moved to its screen and maximized there. The
// size in between is what the user gets when they un-maximize it later.
// `state` is only sent when it changes: asking a normal window to become normal
// brings it to the front on some systems.
async function placeWindow(win, { left, top, width, height, state }) {
  if (state === 'minimized') return chrome.windows.update(win.id, { state });
  const leaving = win.state !== 'normal' ? { state: 'normal' } : {};
  if (state === 'normal') return chrome.windows.update(win.id, { ...leaving, left, top, width, height });
  await chrome.windows.update(win.id, {
    ...leaving,
    left: Math.round(left + width * 0.08), top: Math.round(top + height * 0.08),
    width: Math.round(width * 0.84), height: Math.round(height * 0.84),
  });
  return chrome.windows.update(win.id, { state });
}

// Moves windows and checks that they arrived. One round is not always enough:
// after a screen change the system may still be moving windows itself, and a
// window that crosses to a screen with another scale can get the wrong size.
// moves: [{ id, to }]. Returns the moves that did not succeed.
async function moveWindows(moves, rounds = [0, 400], stillWanted = () => true) {
  let left = moves;
  const arrived = new Set();
  for (const delay of rounds) {
    if (delay) await pause(delay);
    if (!stillWanted()) return [];
    const open = new Map((await movableWindows()).map(win => [win.id, win]));
    // One that was in place, is in front and is elsewhere now has been moved by the user.
    left = moves.filter(({ id, to }) => open.has(id) && !WLM_SCREENS.inPlace(open.get(id), to) && !(arrived.has(id) && open.get(id).focused));
    for (const move of moves) if (open.has(move.id) && WLM_SCREENS.inPlace(open.get(move.id), move.to)) arrived.add(move.id);
    for (const move of left) {
      await placeWindow(open.get(move.id), move.to).then(win => { if (win && WLM_SCREENS.inPlace(win, move.to)) arrived.add(move.id); }, error => console.warn('A window could not be moved:', error.message));
    }
  }
  if (left.length === 0) return [];
  const open = new Map((await movableWindows()).map(win => [win.id, win]));
  return left.filter(move => open.has(move.id) && !WLM_SCREENS.inPlace(open.get(move.id), move.to));
}

// ---- Applying a layout --------------------------------------------------

// behavior:
//   arrange             move what is open, open what is missing, close nothing
//   close_all           the same, then close the windows the layout does not use
//   smart_close_pinned  the same, but windows with a pinned tab stay
//   merge               always open a new copy, touch nothing else
// keepWindowId is the window in use, where the request came from. It is never closed.
// Nor is one with something that Undo could not open again: a file of this computer, a
// page of Chrome.
// own: the open windows that are this layout's, Map(window id -> index).
// gentle: the layout opens by itself, nobody has asked for it now.

// One at a time: a second click on Apply finds the first one done, and opens
// nothing twice.
let applyQueue = Promise.resolve();
function inApplyQueue(task) {
  const run = applyQueue.then(task);
  applyQueue = run.catch(() => {});
  return run;
}

function applyLayout(layout, options) {
  return inApplyQueue(() => applyLayoutNow(layout, options));
}

// Counts the layouts applied. A put-back that is still checking its windows
// stops when this changes: the user has decided where they go.
let layoutsApplied = 0;

async function applyLayoutNow(layout, { name = '', behavior, fit = true, lazyTabs = false, keepWindowId, raise = true, own = new Map(), gentle = false }) {
  layoutsApplied++;
  const displays = await chrome.system.display.getInfo();
  if (!displays || displays.length === 0) return { success: false, message: t('No display information available.') };

  const open = (await movableWindows()).filter(win => !win.incognito);
  const { leads } = await chrome.storage.local.get('leads');
  const { steps, extras } = WLM_ARRANGE.plan(layout.windows, behavior === 'merge' ? [] : open.map(comparable), {
    leads: WLM_PAGES.leadsFrom(leads), owns: (win, now) => own.get(now.id) === layout.windows.indexOf(win), gentle,
  });
  const unused = behavior === 'close_all' || behavior === 'smart_close_pinned'
    ? open.filter(win => extras.includes(win.id) && win.type === 'normal' && win.id !== keepWindowId
      && !(behavior === 'smart_close_pinned' && win.tabs.some(tab => tab.pinned)))
    : [];
  const canReopen = ({ url, pendingUrl }) => WLM_PAGES.isBlank(url || pendingUrl) || WLM.sanitizeUrl(url || pendingUrl) !== null;
  const closing = unused.filter(win => win.tabs.every(canReopen));
  const spared = unused.length - closing.length;

  // Written before anything moves and again when it is known what was opened, so
  // Undo is there even if something goes wrong half way.
  const { lastSession: earlier } = await chrome.storage.local.get('lastSession');
  const opened = { tabs: [], splits: [] };
  const remember = () => rememberForUndo({ name, open, closing, opened, displays });
  await remember();

  const moves = [];
  const filled = []; // [index in the layout, window id]
  const outOfSight = new Set(); // tabs to unload once they have their page
  const missing = steps.reduce((n, step) => n + step.tabs.filter(tab => tab.tabId === null).length, 0);
  for (const [index, step] of steps.entries()) {
    const saved = layout.windows[index];
    const place = WLM.planPlacement(saved, displays, layout.displays, { fit });
    try {
      const { windowId, tabIds } = await fillWindow(saved, step, place, opened);
      await joinSplits(saved, tabIds, opened);
      if (step.windowId === null) {
        const front = Math.max(0, saved.tabs.findIndex(tab => tab.active));
        await chrome.tabs.update(tabIds[front], { active: true }).catch(() => {});
        if (lazyTabs && missing > LAZY_TAB_THRESHOLD) step.tabs.forEach((tab, i) => { if (tab.tabId === null && i !== front) outOfSight.add(tabIds[i]); });
      }
      moves.push({ id: windowId, to: place, focused: saved.focused });
      filled.push([index, windowId]);
    } catch (error) {
      console.error('A window of the layout could not be opened:', error.message);
    }
  }
  await remember();
  followTabs(opened.tabs, outOfSight).catch(error => console.warn('The new tabs could not be followed:', error.message));
  if (moves.length === 0) return { success: false, message: t('The layout could not be opened.') };

  const moved = moves.filter(move => {
    const win = open.find(candidate => candidate.id === move.id);
    return win && !WLM_SCREENS.inPlace(win, move.to);
  }).length;
  // Nobody has asked for it now: a presentation goes on, what the user minimized stays so.
  await moveWindows(gentle ? moves.filter(({ id }) => !open.some(win => win.id === id && WLM_SCREENS.isResting(win))) : moves);
  for (const win of closing) await chrome.windows.remove(win.id).catch(() => {});

  // A second click on Apply finds nothing to do. It must not take away the
  // chance to undo the first one.
  const nothingDone = moved + opened.tabs.length + opened.splits.length + closing.length === 0 && !steps.some(step => step.tabs.some(tab => tab.move));
  if (nothingDone) await (earlier ? chrome.storage.local.set({ lastSession: earlier }) : chrome.storage.local.remove('lastSession'));

  // Without this a layout can end up behind a window that is not part of it.
  if (raise) {
    for (const move of [...moves].sort((a, b) => a.focused - b.focused)) {
      await chrome.windows.update(move.id, { focused: true }).catch(() => {});
    }
  }
  return { success: true, moved, opened: opened.tabs.length, closed: closing.length, spared, filled, changed: !nothingDone };
}

// An open window as lib/arrange.js wants it. A tab that a layout has just opened
// counts as the page it was opened for, wherever the site is taking it.
const comparable = win => ({
  ...win, compact: win.type !== 'normal',
  tabs: win.tabs.map(tab => ({ id: tab.id, url: arriving.has(tab.id) ? arriving.get(tab.id).asked : firstSeen.get(tab.id) || tab.url || tab.pendingUrl })),
});

// Creates the window when there is none to reuse, then brings over or opens its
// tabs in order. Returns the id of every tab, in the order of the layout.
async function fillWindow(saved, step, place, opened) {
  let windowId = step.windowId;
  const tabIds = [];
  for (const [i, tab] of saved.tabs.entries()) {
    const { tabId, move } = step.tabs[i];
    let id = tabId;
    if (windowId === null) {
      const { left, top, width, height } = place;
      const type = saved.compact ? 'popup' : 'normal';
      const created = await chrome.windows.create({ ...(id === null ? { url: tab.url } : { tabId: id }), type, left, top, width, height, focused: false });
      windowId = created.id;
      if (id === null) id = (created.tabs && created.tabs[0] ? created.tabs[0] : (await chrome.tabs.query({ windowId }))[0]).id;
      if (tab.pinned) await chrome.tabs.update(id, { pinned: true }).catch(() => {});
    } else if (id === null) {
      id = (await chrome.tabs.create({ windowId, url: tab.url, active: false, pinned: tab.pinned })).id;
    } else if (move) {
      await chrome.tabs.move(id, { windowId, index: -1 });
      // A tab loses its pin when it changes window.
      if (tab.pinned) await chrome.tabs.update(id, { pinned: true }).catch(() => {});
    }
    if (tabId === null) opened.tabs.push({ id, url: tab.url });
    tabIds.push(id);
  }
  return { windowId, tabIds };
}

// Shows pairs of tabs side by side again. Chrome has offered this to extensions
// only since 2026, so older versions keep the two tabs next to each other.
async function joinSplits(saved, tabIds, opened) {
  if (typeof chrome.tabs.createSplit !== 'function') return;
  for (let i = 0; i + 1 < saved.tabs.length; i++) {
    const pair = saved.tabs[i].split;
    if (pair === undefined || saved.tabs[i + 1].split !== pair) continue;
    try {
      const [first, second] = await Promise.all([chrome.tabs.get(tabIds[i]), chrome.tabs.get(tabIds[i + 1])]);
      if (first.splitViewId > -1 || second.splitViewId > -1) continue; // already side by side, or with another tab
      if (second.index !== first.index + 1) await chrome.tabs.move(second.id, { index: second.index > first.index ? first.index + 1 : first.index });
      opened.splits.push(await chrome.tabs.createSplit([first.id, second.id]));
    } catch (error) {
      console.warn('Split View could not be restored:', error.message);
    }
  }
}

// ---- The open windows, in the shape of a ready-made layout --------------

// Puts the windows that are open into the places of a ready-made layout. The one in
// use gets the first place, the others follow in the order they were used. If they
// are not enough, the tabs used last come out of the one in use. No page is opened,
// closed or reloaded, and Undo takes it all back.
// places: [{ left, top, width, height, displayId, tabs: [{ url }] }], see WLM_SHAPES.place().
// onlyOn: the display whose windows take part. Without it, those of every screen.
function arrangeOpen(places, options) {
  return inApplyQueue(() => arrangeOpenNow(places, options));
}

// Divides the screen of the window in use among the windows on it, see WLM_SHAPES.divisions().
async function divideScreen(id, keepWindowId) {
  const [displays, open] = await Promise.all([chrome.system.display.getInfo(), movableWindows()]);
  const inUse = open.find(win => win.id === keepWindowId);
  const display = displays.find(d => d.id === WLM.getDisplayForWindow(inUse, displays));
  const division = display && WLM_SHAPES.divisions(display).find(one => one.id === id);
  if (!division) return { success: false, message: t('These places are too narrow for ordinary windows.') };
  const { windows: places } = WLM_SHAPES.place({ windows: division.windows.map(place => ({ ...place, screen: 0, pages: [] })) }, [display]);
  return arrangeOpen(places, { keepWindowId, onlyOn: display.id });
}

async function arrangeOpenNow(places, { name = '', keepWindowId, onlyOn } = {}) {
  layoutsApplied++;
  const displays = await chrome.system.display.getInfo();
  const open = (await movableWindows()).filter(win => !win.incognito);
  const usedAt = win => Math.max(...win.tabs.filter(tab => tab.active).map(tab => tab.lastAccessed || 0), 0);
  const usable = open.filter(win => win.type === 'normal' && !WLM_SCREENS.isResting(win) && (onlyOn === undefined || WLM.getDisplayForWindow(win, displays) === onlyOn))
    .sort((a, b) => (b.id === keepWindowId) - (a.id === keepWindowId) || usedAt(b) - usedAt(a));
  if (usable.length === 0) return { success: false, message: t('No open window to arrange.') };

  // Never beyond a screen, whatever was asked.
  const targets = places.map(place => ({ ...WLM.planPlacement({ ...place, state: 'normal' }, displays, displays), tabs: Array.isArray(place.tabs) ? place.tabs : [] }));
  const pages = usable.map(win => ({ ...win, tabs: win.tabs.map(tab => ({ ...tab, url: tab.url || tab.pendingUrl })) }));
  const chosen = WLM_SHAPES.assign(targets, pages, WLM_SITES);
  if (chosen.length === 0) return { success: false, message: t('These places are too narrow for ordinary windows.') };

  await rememberForUndo({ name, open, closing: [], opened: { tabs: [], splits: [] }, displays });
  const moves = [];
  for (const { place, windowId, tabId } of chosen) {
    const { left, top, width, height } = targets[place];
    let id = windowId;
    if (tabId !== undefined) id = (await chrome.windows.create({ tabId, left, top, width, height, focused: false }).catch(() => null) || {}).id;
    if (id !== undefined) moves.push({ id, to: { left, top, width, height, state: 'normal' } });
  }
  const failed = await moveWindows(moves);
  for (const { id } of [...moves].reverse()) await chrome.windows.update(id, { focused: true }).catch(() => {}); // none stays behind another window
  const placed = moves.length - failed.length;
  return {
    success: placed > 0,
    message: placed === 0 ? t('The windows could not be moved.')
      : `${t('In place: {windows}.', { windows: I18N.count(placed, 'window') })}${open.length > chosen.length ? ' ' + t('The others stayed where they were.') : ''}`,
  };
}

// ---- After the pages have been asked for --------------------------------

// The tabs a layout has opened whose page has not settled yet, by id.
const arriving = new Map();

// Follows the tabs a layout has just opened, until their pages have settled.
// Sites send the browser on to other addresses. That is not the user's doing: Undo
// can still close such a tab, and the next time the layout is applied that address
// counts as the one it asks for. Only in the window in front, once its page is
// complete, somebody may have clicked: another page then counts as theirs.
// While some pages are loading the computer is busy and the others are late as well,
// so the time to settle starts when the last one is there.
// A tab out of sight is unloaded once it has its page and title. Unloaded before,
// it would stay blank for ever: Chrome only keeps the address of a page that has
// arrived. One that does not arrive in time is left alone.
async function followTabs(tabs, outOfSight) {
  const mine = tabs.map(({ id, url }) => ({ id, asked: url, seen: new Set(), went: new Set(), at: null, since: Date.now(), complete: false, unload: outOfSight.has(id) }));
  for (const tab of mine) arriving.set(tab.id, tab);
  const end = Date.now() + FOLLOW_MS;
  let left = mine;
  while (left.length && Date.now() < end) {
    const busy = left.some(tab => !tab.complete);
    if (busy) for (const tab of left) tab.since = Date.now();
    await pause(busy ? 300 : 600);
    const windows = await movableWindows();
    const front = new Set(windows.filter(win => win.focused).map(win => win.id));
    const now = new Map(windows.flatMap(win => win.tabs).map(tab => [tab.id, tab]));
    const done = new Set(left.filter(tab => !stillArriving(tab, now.get(tab.id), front)));
    // Where the others have got to is noted too: Chrome may be closed before they have settled.
    const news = left.filter(tab => done.has(tab) || (tab.complete && tab.noted !== tab.at));
    if (news.length) await inApplyQueue(() => noteArrivals(news)).catch(() => {});
    for (const tab of done) arriving.delete(tab.id);
    left = left.filter(tab => !done.has(tab));
  }
  for (const tab of left) tab.unload = false;
  if (left.length) await inApplyQueue(() => noteArrivals(left)).catch(() => {});
  for (const tab of left) arriving.delete(tab.id);
}

// Notes what a tab shows now. False when there is nothing more to wait for.
//   at: where the site has taken it. seen: every address on the way. went: the same,
//   and where it was if somebody may have clicked.
function stillArriving(tab, now, front) {
  if (!now || now.active || now.splitViewId > -1) tab.unload = false; // closed, or in view
  if (!now) return false;
  if (!WLM.sanitizeUrl(now.url)) return true; // no page yet
  const inUse = now.active && front.has(now.windowId);
  const settled = () => Date.now() - tab.since >= SETTLED_MS;
  if (tab.at !== now.url) {
    tab.went.add(now.url);
    // Settled and only now in front: it is there that somebody has just clicked.
    if (tab.complete && inUse && (settled() || !(WLM_PAGES.isInside(tab.asked, now.url) || WLM_PAGES.isSignIn(now.url)))) return false;
    Object.assign(tab, { at: now.url, since: Date.now() });
    tab.seen.add(now.url);
  }
  tab.complete = tab.complete || now.status === 'complete';
  if (tab.unload) return !tab.complete && (!now.title || now.url.includes(now.title));
  return !tab.complete || !inUse || !settled();
}

async function noteArrivals(tabs) {
  const { lastSession, leads: known } = await chrome.storage.local.get(['lastSession', 'leads']);
  let leads = known;
  for (const tab of tabs) {
    const entry = lastSession && lastSession.opened && lastSession.opened.tabs.find(({ id, url }) => id === tab.id && url === tab.asked);
    if (entry) entry.seen = [...tab.seen].map(url => WLM_PAGES.hash(WLM.urlKey(url)));
    if (tab.at) leads = WLM_PAGES.learn(leads, tab.asked, tab.at, [...tab.went]);
    tab.noted = tab.at;
    if (!tab.unload) continue;
    const unloaded = await chrome.tabs.discard(tab.id).catch(() => null);
    if (unloaded && entry) entry.id = unloaded.id; // Chrome may give an unloaded tab a new id
  }
  await chrome.storage.local.set({ leads: leads || [], ...(lastSession ? { lastSession } : {}) });
}

// ---- Undoing it ---------------------------------------------------------

// Kept in storage.local: windows that were closed can be reopened even after a
// restart. Everything else is only undone while the ids are still valid.
async function rememberForUndo({ name, open, closing, opened, displays }) {
  const closed = closing.filter(win => win.tabs.some(tab => WLM.sanitizeUrl(tab.url)));
  await chrome.storage.local.set({
    lastSession: {
      name,
      savedAt: Date.now(),
      session: await browserSession(),
      layout: describeWindows(closed, displays),
      closed: closed.map(win => win.id),
      before: open.map(win => ({
        id: win.id, left: win.left, top: win.top, width: win.width, height: win.height, state: win.state, focused: win.focused,
        tabs: win.tabs.map(tab => ({ id: tab.id, pinned: tab.pinned, groupId: tab.groupId })),
      })),
      opened,
    },
  });
}

function undoLastApply() {
  return inApplyQueue(async () => {
    const { lastSession } = await chrome.storage.local.get('lastSession');
    if (!lastSession || !lastSession.layout) return { success: false, message: t('Nothing to undo.') };

    const valid = lastSession.before && lastSession.session === await browserSession();
    if (valid) await putProgramsBack(lastSession);
    const stay = valid ? await takeBack(lastSession) : 0;
    // A page with unsaved work asks first: it can refuse to close, or close much later. So it is
    // now that one has to see which windows are gone.
    const open = valid ? new Set((await movableWindows()).map(win => win.id)) : new Set();
    const closed = WLM.sanitizeLayout({ ...lastSession.layout, windows: lastSession.layout.windows.filter((_, i) => !open.has((lastSession.closed || [])[i])) });
    if (closed) {
      const result = await applyLayoutNow(closed, { behavior: 'merge' });
      if (!result.success) return result;
    }
    await chrome.storage.local.remove('lastSession');
    return {
      success: true,
      message: t('Previous layout restored.') + (stay ? ' ' + t('Not closed, in case you are using them: {tabs}.', { tabs: I18N.count(stay, 'tab') }) : '')
        + (valid && lastSession.programs && lastSession.programs.started.length ? ' ' + t('Still open: {programs}.', { programs: lastSession.programs.started.join(', ') }) : ''),
    };
  });
}

// Chrome moves tabs between ordinary windows only. One that is in a compact window
// is first given an ordinary window of its own.
async function bringTab(id, windowId) {
  const { windowId: from } = await chrome.tabs.get(id);
  if ((await chrome.windows.get(from)).type !== 'normal') await chrome.windows.create({ tabId: id, focused: false });
  await chrome.tabs.move(id, { windowId, index: -1 });
}

// chrome.tabs.remove() answers when the tab is gone. A page with unsaved work asks the user
// first, and may stay: never wait for that for ever. Returns whether it is gone.
async function closeTab(id) {
  await Promise.race([chrome.tabs.remove(id).catch(() => {}), pause(1500)]);
  return !(await chrome.tabs.get(id).then(() => true, () => false));
}

// Returns how many tabs were left open because the user may be using them.
async function takeBack({ before, opened }) {
  for (const id of opened.splits || []) await chrome.tabs.unsplit(id).catch(() => {});

  // Tabs return to the window and position they had. A window that was emptied
  // has closed by itself, so it is made again from its first tab.
  const newIds = new Map();
  for (const win of before) {
    const now = new Map((await chrome.tabs.query({})).map(tab => [tab.id, tab]));
    const tabs = win.tabs.filter(tab => now.has(tab.id));
    if (tabs.length === 0) continue;
    let windowId = win.id;
    if (!(await chrome.windows.get(windowId).then(() => true, () => false))) {
      const { left, top, width, height } = win;
      // Its screen may have gone since: then Chrome chooses the place.
      windowId = (await chrome.windows.create({ tabId: tabs[0].id, left, top, width, height, focused: false })
        .catch(() => chrome.windows.create({ tabId: tabs[0].id, focused: false }))).id;
      newIds.set(win.id, windowId);
    }
    const mine = new Set(opened.tabs.map(tab => tab.id));
    const order = (await chrome.tabs.query({ windowId })).filter(tab => !mine.has(tab.id)).map(tab => tab.id);
    if (order.join() === tabs.map(tab => tab.id).join()) continue;
    for (const [index, tab] of tabs.entries()) {
      const { windowId: from, groupId } = now.get(tab.id);
      if (from !== windowId) await bringTab(tab.id, windowId).catch(() => {});
      if (tab.pinned) await chrome.tabs.update(tab.id, { pinned: true }).catch(() => {});
      await chrome.tabs.move(tab.id, { index }).catch(() => {});
      if (tab.groupId > -1 && (from !== windowId || groupId !== tab.groupId)) await chrome.tabs.group({ tabIds: tab.id, groupId: tab.groupId }).catch(() => {});
    }
  }

  // Close what the layout opened, except tabs the user has gone elsewhere with. To a login
  // page it is the site that goes.
  let stay = 0;
  for (const { id, url, seen = [] } of opened.tabs) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (!tab) continue;
    const here = tab.pendingUrl || tab.url || url;
    if (WLM_PAGES.isStill(url, here) || WLM_PAGES.isSignIn(here) || seen.includes(WLM_PAGES.hash(WLM.urlKey(here))) || arriving.has(id)) stay += await closeTab(id) ? 0 : 1;
    else stay++;
  }

  const moves = before.map(({ id, left, top, width, height, state }) => ({ id: newIds.get(id) || id, to: { left, top, width, height, state } }));
  await moveWindows(moves);
  const focused = before.find(win => win.focused);
  if (focused) await chrome.windows.update(newIds.get(focused.id) || focused.id, { focused: true }).catch(() => {});
  return stay;
}

// What Undo would take back, for the interface. null when there is nothing.
async function getLastSession() {
  const { lastSession } = await chrome.storage.local.get('lastSession');
  if (!lastSession || !lastSession.layout) return { session: null };
  const closed = lastSession.layout.windows.length;
  const valid = lastSession.before && lastSession.session === await browserSession();
  if (!valid && closed === 0) return { session: null };
  return { session: { name: lastSession.name || '', savedAt: lastSession.savedAt, windows: closed } };
}
