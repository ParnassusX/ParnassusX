// Reads the windows that are open, moves them, applies a layout and undoes it.
// Loaded by background.js. What goes where is decided in lib/arrange.js.

// Layouts that open more tabs than this load only the tabs in view; the others
// are created unloaded, and load when the user opens them.
const LAZY_TAB_THRESHOLD = 10;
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
async function captureCurrentWindowLayout() {
  try {
    const [windows, displays] = await Promise.all([movableWindows(), chrome.system.display.getInfo()]);
    if (!displays || displays.length === 0) return { error: t('No display information available.') };
    return describeWindows(windows.filter(win => win.state !== 'minimized' && !win.incognito), displays);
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
  for (const delay of rounds) {
    if (delay) await pause(delay);
    if (!stillWanted()) return [];
    const open = new Map((await movableWindows()).map(win => [win.id, win]));
    left = moves.filter(move => open.has(move.id) && !WLM_SCREENS.inPlace(open.get(move.id), move.to));
    for (const move of left) {
      await placeWindow(open.get(move.id), move.to).catch(error => console.warn('A window could not be moved:', error.message));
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
// keepWindowId is the window the request came from. It is never closed, so the
// side panel that asked does not disappear.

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

async function applyLayoutNow(layout, { name = '', behavior, fit = true, lazyTabs = false, keepWindowId, raise = true }) {
  layoutsApplied++;
  const displays = await chrome.system.display.getInfo();
  if (!displays || displays.length === 0) return { success: false, message: t('No display information available.') };

  const open = (await movableWindows()).filter(win => !win.incognito);
  const comparable = open.map(win => ({ ...win, compact: win.type !== 'normal', tabs: win.tabs.map(tab => ({ id: tab.id, url: tab.url || tab.pendingUrl })) }));
  const { steps, extras } = WLM_ARRANGE.plan(layout.windows, behavior === 'merge' ? [] : comparable);
  const closing = behavior === 'close_all' || behavior === 'smart_close_pinned'
    ? open.filter(win => extras.includes(win.id) && win.type === 'normal' && win.id !== keepWindowId
      && !(behavior === 'smart_close_pinned' && win.tabs.some(tab => tab.pinned)))
    : [];

  // Written before anything moves and again when it is known what was opened, so
  // Undo is there even if something goes wrong half way.
  const { lastSession: earlier } = await chrome.storage.local.get('lastSession');
  const opened = { tabs: [], splits: [] };
  const remember = () => rememberForUndo({ name, open, closing, opened, displays });
  await remember();

  const moves = [];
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
        if (lazyTabs && missing > LAZY_TAB_THRESHOLD) await unloadHiddenTabs(windowId, opened);
      }
      moves.push({ id: windowId, to: place, focused: saved.focused });
    } catch (error) {
      console.error('A window of the layout could not be opened:', error.message);
    }
  }
  await remember();
  if (moves.length === 0) return { success: false, message: t('The layout could not be opened.') };

  const moved = moves.filter(move => {
    const win = open.find(candidate => candidate.id === move.id);
    return win && !WLM_SCREENS.inPlace(win, move.to);
  }).length;
  await moveWindows(moves);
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
  return { success: true, moved, opened: opened.tabs.length, closed: closing.length };
}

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

// Unloads the tabs that are not in view. They keep their address and title.
async function unloadHiddenTabs(windowId, opened) {
  for (const tab of await chrome.tabs.query({ windowId })) {
    const entry = opened.tabs.find(o => o.id === tab.id);
    if (!entry || tab.active || tab.splitViewId > -1) continue;
    const unloaded = await chrome.tabs.discard(tab.id).catch(() => null);
    if (unloaded) entry.id = unloaded.id; // Chrome may give an unloaded tab a new id
  }
}

// ---- Undoing it ---------------------------------------------------------

// Kept in storage.local: windows that were closed can be reopened even after a
// restart. Everything else is only undone while the ids are still valid.
async function rememberForUndo({ name, open, closing, opened, displays }) {
  await chrome.storage.local.set({
    lastSession: {
      name,
      savedAt: Date.now(),
      session: await browserSession(),
      layout: describeWindows(closing.filter(win => win.tabs.some(tab => WLM.sanitizeUrl(tab.url))), displays),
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

    const stay = lastSession.before && lastSession.session === await browserSession() ? await takeBack(lastSession) : 0;
    const closed = WLM.sanitizeLayout(lastSession.layout);
    if (closed) {
      const result = await applyLayoutNow(closed, { behavior: 'merge' });
      if (!result.success) return result;
    }
    await chrome.storage.local.remove('lastSession');
    return {
      success: true,
      message: t('Previous layout restored.') + (stay ? ' ' + t('Still open because you used them: {tabs}.', { tabs: I18N.count(stay, 'tab') }) : ''),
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

// Returns how many tabs were left open because the user went on using them.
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
      windowId = (await chrome.windows.create({ tabId: tabs[0].id, left, top, width, height, focused: false })).id;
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

  // Close what the layout opened, except tabs the user has gone elsewhere with.
  let stay = 0;
  for (const { id, url } of opened.tabs) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (!tab) continue;
    if (WLM.urlKey(tab.pendingUrl || tab.url || url) === WLM.urlKey(url)) await chrome.tabs.remove(id).catch(() => {});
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
