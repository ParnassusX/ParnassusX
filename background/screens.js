// Remembers where the windows are on each set of screens, and puts them back
// when that set returns. What is stored and how windows are recognised is in
// lib/screens.js. Loaded by background.js.
//
// chrome.storage.local.screenMemory   the memory, see lib/screens.js
// chrome.storage.session.screenState  {
//   ids:     { windowId: token } for this browser session
//   held:    { token: 'waiting' | 'failed' } windows that are not where they belong:
//            minimized by the user or full screen when the screens changed, or
//            impossible to move
//   changed: the screens changed, or Chrome was opened again, and the windows have
//            not been dealt with yet
//   closed:  no browser window was open at the last look, but Chrome was running
//   offer:   { count, layout, at }          waiting for a click (Ask, or no Pro)
//   done:    { count, layout, at, before }  the last put-back, for Undo. Or
//            { kept: true, at, key, places, offer } "Keep as is", for Undo too
//   missing: { count, tokens, some, at }    Chrome started without these windows of the last
//            time. some: others did come back, so it is set to reopen them
//   reopened: { count, at }                 Sash has opened them, see background/reopen.js
//   checked: { count, at }                  it started with them, and they were in place
//   left:    { key: at }                    when a set of screens went away
// }
// chrome.storage.local.startsEmpty  the user knows that Chrome does not reopen its windows

const SETTLE_MS = 1500;            // monitors come up one at a time
const STARTUP_SETTLE_MS = 3000;    // Chrome is still reopening its windows
const CAPTURE_MS = 1000;
const PUT_BACK_ROUNDS = [0, 700, 1800]; // the system may still be moving windows
const RESTORE_MS = 30 * 60 * 1000; // after a start, windows of the last time can still come back
const BRIEF_MS = 4 * 60 * 60 * 1000; // lunch, a long call: not a new day
const ANSWER_MS = 10 * 60 * 1000;  // who has not answered an offer by then is not going to
const SAME_UNDO_MS = 2 * 60 * 1000; // windows that follow within this time share one Undo
const SCREEN_MODES = ['auto', 'ask', 'off'];

let captureTimer = null;
let settleTimer = null;
let ignoreMovesUntil = 0;          // our own moves are not the user's
const movedByHand = new Set();
const dragged = new Set();         // the same, while in front: surely the user, not the system
let lastUse = 0;                   // when the user last did something in the browser
let screensMoving = false;         // from a change of screens until the windows are looked at on the new ones
// What each tab showed when its window was opened. A moment later its site may have sent it
// to a login page, and nobody would recognise it.
const firstSeen = new Map(); // tab id -> address

let screenQueue = Promise.resolve();
function inScreenQueue(task) {
  const run = screenQueue.then(task);
  screenQueue = run.catch(error => console.error('Screen memory:', error.message));
  return run;
}

// Also off until the user has agreed to what is remembered.
async function screenMode() {
  if (!await hasConsent()) return 'off';
  const { screenMode: mode } = await chrome.storage.sync.get({ screenMode: 'auto' }).catch(() => ({ screenMode: 'auto' }));
  return SCREEN_MODES.includes(mode) ? mode : 'auto';
}

async function readScreens() {
  const [local, session] = await Promise.all([chrome.storage.local.get('screenMemory'), chrome.storage.session.get('screenState')]);
  return {
    memory: WLM_SCREENS.readMemory(local.screenMemory),
    state: { ids: {}, held: {}, changed: false, closed: false, offer: null, done: null, missing: null, reopened: null, checked: null, ...session.screenState },
    newSession: !session.screenState,
  };
}

async function writeScreens({ memory, state }) {
  WLM_SCREENS.prune(memory, Date.now());
  if (Object.keys(state.ids).length) memory.ids = state.ids; // Chrome has just started: those of the last time are still needed
  await Promise.all([chrome.storage.local.set({ screenMemory: memory }), chrome.storage.session.set({ screenState: state })]);
}

const newToken = () => crypto.randomUUID().slice(0, 8);
const sketchWindows = async () => (await movableWindows()).map(WLM_SCREENS.sketch);
const asOpened = win => ({ ...win, tabs: win.tabs.map(tab => ({ ...tab, url: firstSeen.get(tab.id) || tab.url })) });
async function noteFirst() {
  for (const { tabs } of await movableWindows()) {
    for (const { id, url, pendingUrl } of tabs) if ((url || pendingUrl) && !firstSeen.has(id)) firstSeen.set(id, url || pendingUrl);
  }
}
const noBrowser = windows => !windows.some(win => win.type === 'normal');

async function setBadge(text) {
  await chrome.action.setBadgeBackgroundColor({ color: text === '✓' ? '#15803d' : '#b45309' });
  await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setBadgeText({ text });
}

// The number on the icon says how many windows are waiting for a click, "!" that Chrome did
// not reopen them. "✓", for a minute, that it was Sash that has just moved some.
const TICK_MS = 60000;
async function showBadge({ offer, missing, done, reopened }) {
  const lately = Math.max(done && !done.kept ? done.at : 0, reopened ? reopened.at : 0);
  const justDone = Date.now() - lately < TICK_MS;
  await setBadge(offer ? String(offer.count || '•') : missing ? '!' : justDone ? '✓' : '');
  if (justDone) await chrome.alarms.create('badge', { when: lately + TICK_MS });
}
chrome.alarms.onAlarm.addListener(({ name }) => { if (name === 'badge') readScreens().then(({ state }) => showBadge(state)); });

// ---- Remembering --------------------------------------------------------

function captureSoon() {
  clearTimeout(captureTimer);
  captureTimer = setTimeout(() => { captureTimer = null; capture(); }, CAPTURE_MS);
}

async function capture() {
  await begun; // on a slow computer Chrome has not yet said which windows it has: a start must not pass for everyday work
  if (settleTimer) return;
  if (await screenMode() === 'off') { firstSeen.clear(); return; } // layouts look there too: never an old address
  await inScreenQueue(async () => {
    const screens = await readScreens();
    const { memory, state } = screens;
    const displays = await chrome.system.display.getInfo();
    const key = WLM_SCREENS.setupKey(memory, displays);
    let windows = await sketchWindows();
    // The change was missed, for instance because the computer was asleep. Or the
    // user had closed every browser window and now opens Chrome again: it may have
    // been running all the time (it does on a Mac, or with a web app open), but it
    // reopens its windows as at a start. Either way the windows are not where the
    // user left them: do not store that.
    if (memory.current !== null && (key !== memory.current || (state.closed && !noBrowser(windows)))) {
      state.changed = true;
      await writeScreens(screens);
      settleSoon();
      return;
    }
    memory.current = key;
    state.since = state.since || Date.now();
    state.closed = noBrowser(windows);
    const setup = WLM_SCREENS.touchSetup(memory, key, displays, Date.now());
    const idsBefore = state.ids;
    const before = { ...memory.windows };
    state.ids = WLM_SCREENS.bind(memory, idsBefore, windows, newToken, Date.now(), Object.keys(idsBefore).length === 0);
    WLM_SCREENS.noteClosed(memory, idsBefore, state.ids, Date.now());
    WLM_SCREENS.forgetClosed(state.held, state.ids);

    // Chrome did not close properly and the user has pressed Restore, a while after the start.
    const returned = new Set(windows.filter((win) => {
      const known = before[state.ids[win.id]];
      return known && known.seen < state.since && Date.now() - state.since < RESTORE_MS && WLM_SCREENS.samePages(win, known);
    }).map(win => state.ids[win.id]));
    const late = WLM_SCREENS.latecomers(windows, state.ids, idsBefore, state.held, returned);
    for (const win of late) delete state.held[state.ids[win.id]];
    if (late.length && setup.then !== 'nothing') {
      // If an offer is already waiting for an answer, they join it.
      const { back } = WLM_SCREENS.planPutBack(memory, key, state.offer ? windows : late, state.ids, displays);
      if (back.length) {
        await bringBack(screens, back, windows, state.offer && state.offer.layout, [0, 300]);
        await showBadge(state);
        windows = await sketchWindows();
      }
    }
    if (state.missing) { // the user may have brought some back
      const open = new Set(Object.values(state.ids));
      const tokens = state.missing.tokens.filter(token => !open.has(token));
      if (tokens.length < state.missing.tokens.length) {
        state.missing = tokens.length ? { ...state.missing, count: tokens.length, tokens } : null;
        await showBadge(state);
      }
    }
    for (const win of windows) {
      if (movedByHand.has(win.id) && state.held[state.ids[win.id]] === 'failed') delete state.held[state.ids[win.id]];
    }
    WLM_SCREENS.noteOpen(memory, windows, state.ids);
    // While an offer is waiting the memory holds the good places. Storing where the
    // windows are now would throw them away. But some never answer, and arrange their
    // windows by hand every morning: after a while the windows they have dragged stay
    // where they are, and are no longer offered.
    if (!state.offer) WLM_SCREENS.recordPlaces(memory, key, windows, state.ids, Date.now(), state.held);
    else {
      const byHand = new Set([...(state.offer.byHand || []), ...[...dragged].map(id => state.ids[id])]);
      state.offer.byHand = [...byHand];
      if (byHand.size && Date.now() - state.offer.at > ANSWER_MS) {
        const offered = Object.fromEntries(Object.values(state.ids).filter(token => !byHand.has(token)).map(token => [token, 'offered']));
        WLM_SCREENS.recordPlaces(memory, key, windows, state.ids, Date.now(), { ...state.held, ...offered });
        const { back } = WLM_SCREENS.planPutBack(memory, key, windows, state.ids, displays);
        state.offer = back.length || state.offer.layout ? { ...state.offer, count: back.length, byHand: [] } : null;
        await showBadge(state);
      }
    }
    movedByHand.clear();
    dragged.clear();
    firstSeen.clear();
    screensMoving = false;
    await writeScreens(screens);
  });
}

// ---- Putting windows back -----------------------------------------------

function settleSoon(delay = SETTLE_MS) {
  clearTimeout(captureTimer);
  clearTimeout(settleTimer);
  captureTimer = null;
  settleTimer = setTimeout(() => { settleTimer = null; settle(); }, delay);
}

// Chrome also reports changes that leave the screens as they were, such as a
// taskbar that hides. Those are not a reason to move anything.
async function screensChanged() {
  if (await screenMode() === 'off') return;
  const displays = await chrome.system.display.getInfo();
  const changed = await inScreenQueue(async () => {
    const screens = await readScreens();
    if (screens.memory.current !== null && WLM_SCREENS.setupKey(screens.memory, displays) !== screens.memory.current) {
      screens.state.changed = true;
      screens.state.left = { ...screens.state.left, [screens.memory.current]: Date.now() }; // when these screens went away
      await writeScreens(screens);
    }
    return screens.state.changed;
  });
  if (changed) settleSoon();
}

async function settle() {
  if (await screenMode() === 'off') return;
  await inScreenQueue(async () => {
    const screens = await readScreens();
    const { memory, state } = screens;
    const displays = await chrome.system.display.getInfo();
    const key = WLM_SCREENS.setupKey(memory, displays);
    const setup = WLM_SCREENS.touchSetup(memory, key, displays, Date.now());
    const started = Object.keys(state.ids).length === 0 && !state.closed;
    const again = started || state.closed; // Chrome has just opened its windows
    const look = async () => (await movableWindows()).map(again ? asOpened : win => win).map(WLM_SCREENS.sketch);
    let windows = await look();
    // A linked layout opens when its screens connect, not whenever the user opens
    // the first window again on the same screens.
    const reopened = state.closed && memory.current === key;
    // Nor when a screen went dark for a moment and the set is the same as before. Nor when
    // the monitor only went to sleep: the layout has opened here already and nobody has
    // touched the browser since. What the user has closed or moved then stays so. The
    // windows themselves go back all the same.
    const { linked = {} } = state;
    const { lastUse: used = 0 } = await chrome.storage.session.get('lastUse');
    const left = (state.left || {})[key] || setup.at;
    const slept = linked[key] === setup.layout && used <= left && Date.now() - left < BRIEF_MS;
    const layout = reopened || slept || (state.since && memory.current === key) ? null : await linkedLayout(setup);
    if (layout) state.linked = { ...linked, [key]: layout };
    const lastPlaces = again ? WLM_SCREENS.lastBoxes(memory) : {};
    memory.current = key;
    state.since = state.since || Date.now();
    state.ids = WLM_SCREENS.bind(memory, state.ids, windows, newToken, Date.now(), again, lastPlaces);
    WLM_SCREENS.noteHidden(memory, windows, state.ids);
    Object.assign(state, { changed: false, closed: noBrowser(windows), offer: null, done: null, reopened: null, checked: null, held: {} });

    let here = 0;
    if (started) {
      const last = WLM_SCREENS.cameBack(memory, lastPlaces, state.ids);
      memory.since = state.since;
      here = last.here;
      if (!last.gone.length) await chrome.storage.local.remove('startsEmpty');
      const { startsEmpty } = await chrome.storage.local.get('startsEmpty');
      state.missing = last.gone.length && !startsEmpty ? { count: last.gone.length, tokens: last.gone, some: here > 0, at: Date.now() } : null;
      if (state.missing && await reopensByItself()) {
        await openMissing(screens);
        await noteFirst();
        windows = await look();
        state.ids = WLM_SCREENS.bind(memory, state.ids, windows, newToken, Date.now(), again, lastPlaces);
      }
      if (layout) state.missing = null; // it opens what is missing
      if (state.missing) sayWithoutIcon().catch(() => {});
    }
    const plan = WLM_SCREENS.planPutBack(memory, key, windows, state.ids, displays);
    if (here && !plan.back.length && !layout && !state.reopened) state.checked = { count: here, at: Date.now() };
    for (const token of plan.waiting) state.held[token] = 'waiting';
    await moveWindows(plan.rescue, [0]); // a window out of sight helps nobody

    if (setup.then !== 'nothing' && (plan.back.length || layout)) {
      // Nobody has asked for it now: while a window is in full screen the layout waits for a click.
      const presenting = layout && windows.some(win => win.state === 'fullscreen');
      await bringBack(screens, plan.back, windows, presenting ? null : layout, PUT_BACK_ROUNDS);
      if (presenting) state.offer = { count: state.offer ? state.offer.count : 0, layout, at: Date.now() };
    }
    firstSeen.clear();
    await writeScreens(screens);
    await showBadge(state);
  });
  captureSoon();
}

// Chrome hides the icon of an extension until the user pins it, so nobody would see the
// "!". The first time it is said on a page.
async function sayWithoutIcon() {
  const { toldMissing } = await chrome.storage.local.get('toldMissing');
  if (toldMissing || await isPinned()) return;
  await chrome.storage.local.set({ toldMissing: true });
  await chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
}
const isPinned = () => chrome.action.getUserSettings().then(({ isOnToolbar }) => isOnToolbar === true, () => true);

// The layout the user wants on this setup, if it still exists.
async function linkedLayout(setup) {
  if (setup.then !== 'layout' || !setup.layout) return null;
  const { presets = {} } = await chrome.storage.local.get('presets');
  return Object.prototype.hasOwnProperty.call(presets, setup.layout) ? setup.layout : null;
}

// Puts the windows back, or offers to: it depends on what the user has chosen,
// and on whether the automatic part is theirs.
async function bringBack(screens, moves, windows, layout, rounds) {
  if (await screenMode() === 'auto' && (await proStatus()).automatic) {
    const { moved, opened } = await putBack(screens, moves, windows, layout, rounds);
    if (moved || opened) await startTrial();
  } else {
    screens.state.offer = { count: moves.length, layout, at: Date.now() };
  }
}

// Moves the windows and notes where they were, so it can be undone. A window
// that refuses to move keeps its remembered place for the next time.
// Returns how many have moved, and whether the layout had anything to do. If not,
// Undo must leave the layout alone: it would take back an earlier time.
async function putBack(screens, moves, windows, layout, rounds) {
  const { state } = screens;
  const appliedBefore = layoutsApplied;
  ignoreMovesUntil = Infinity; // our own attempts are not the user's
  let failed = await moveWindows(moves, rounds, () => layoutsApplied === appliedBefore);
  if (moves.length && layoutsApplied === appliedBefore) { // the system may push one back right after the last attempt
    await pause(250);
    const now = new Map((await movableWindows()).map(win => [win.id, win]));
    failed = moves.filter(move => now.has(move.id) && !WLM_SCREENS.inPlace(now.get(move.id), move.to));
  }
  ignoreMovesUntil = Date.now() + CAPTURE_MS;
  for (const move of moves) movedByHand.delete(move.id);
  if (layoutsApplied !== appliedBefore) layout = null; // the user has chosen another one meanwhile
  for (const move of failed) state.held[move.token] = 'failed';
  const moved = moves.filter(move => !failed.includes(move));
  const before = moved.map(({ id }) => {
    const { left, top, width, height, state: windowState } = windows.find(win => win.id === id);
    return { id, to: { left, top, width, height, state: windowState } };
  });
  // The layout never closes anything here: nobody is watching.
  const opened = Boolean(layout) && (await applyPreset(layout, { behavior: 'arrange', raise: false, gentle: true, screens })).changed === true;
  if (moved.length || opened) {
    const earlier = state.done && Date.now() - state.done.at < SAME_UNDO_MS ? state.done : { count: 0, layout: null, before: [] };
    const { lastSession } = opened ? await chrome.storage.local.get('lastSession') : {};
    state.done = { count: earlier.count + moved.length, layout: opened ? layout : earlier.layout, applied: opened && lastSession ? lastSession.savedAt : earlier.applied, at: Date.now(), before: [...earlier.before, ...before] };
  }
  state.offer = null;
  return { moved: moved.length, opened };
}

// Windows that have just been opened: there is no earlier place to go back to.
async function moveNew(moves) {
  ignoreMovesUntil = Infinity;
  await moveWindows(moves, [0, 400]);
  ignoreMovesUntil = Date.now() + CAPTURE_MS;
}

// ---- What the interface asks for ----------------------------------------

async function acceptOffer() {
  const response = await inScreenQueue(async () => {
    const screens = await readScreens();
    const { memory, state } = screens;
    if (!state.offer) return { success: false, message: t('Nothing to put back.') };
    const displays = await chrome.system.display.getInfo();
    const windows = await sketchWindows();
    state.ids = WLM_SCREENS.bind(memory, state.ids, windows, newToken, Date.now());
    const plan = WLM_SCREENS.planPutBack(memory, memory.current, windows, state.ids, displays);
    const { moved } = await putBack(screens, plan.back, windows, state.offer.layout, [0, 400]);
    await writeScreens(screens);
    await showBadge(state);
    return { success: true, message: t('Back in place: {windows}.', { windows: I18N.count(moved, 'window') }) };
  });
  captureSoon();
  return response;
}

// "Keep as is": the way the windows are now becomes what is remembered. The places they
// had are kept aside for Undo.
async function dismissOffer() {
  await inScreenQueue(async () => {
    const screens = await readScreens();
    const { memory, state } = screens;
    const setup = memory.setups[memory.current];
    if (state.offer && setup) state.done = { kept: true, at: Date.now(), key: memory.current, places: { ...setup.places }, offer: state.offer };
    state.offer = null;
    await writeScreens(screens);
    await showBadge(state);
  });
  await capture();
  return { success: true, message: t('Kept. This is now how your windows are remembered here.') };
}

// The user knows that Chrome starts without the windows of the last time.
async function startsEmpty() {
  await chrome.storage.local.set({ startsEmpty: true });
  await inScreenQueue(async () => {
    const screens = await readScreens();
    screens.state.missing = null;
    await writeScreens(screens);
    await showBadge(screens.state);
  });
  return { success: true, message: '' };
}

async function undoPutBack() {
  const response = await inScreenQueue(async () => {
    const screens = await readScreens();
    const { done } = screens.state;
    if (!done) return { success: false, message: t('Nothing to undo.') };
    if (done.kept) {
      const setup = screens.memory.setups[done.key];
      if (setup) setup.places = done.places;
      Object.assign(screens.state, { done: null, offer: screens.memory.current === done.key ? { ...done.offer, at: Date.now() } : null });
      await writeScreens(screens);
      await showBadge(screens.state);
      return { success: true, message: t('Their places from before are remembered again.') };
    }
    // Only while it is the last one: another layout applied since has its own Undo.
    const { lastSession } = await chrome.storage.local.get('lastSession');
    if (done.layout && lastSession && lastSession.savedAt === done.applied) await undoLastApply();
    await moveWindows(done.before);
    ignoreMovesUntil = 0;
    screens.state.done = null;
    screens.state.held = {};
    await writeScreens(screens);
    return { success: true, message: t('Your windows are where they were before.') };
  });
  captureSoon();
  return response;
}

async function getScreens() {
  // Asked in its first seconds, before it has looked at the windows: look now.
  if ((await readScreens()).memory.current === null) await capture();
  const [{ memory, state }, mode, pro, { forgottenSetup }] = await Promise.all([readScreens(), screenMode(), proStatus(), chrome.storage.session.get('forgottenSetup')]);
  const setups = Object.entries(memory.setups)
    .map(([key, setup]) => ({
      key,
      title: WLM_SCREENS.setupTitle(setup),
      detail: WLM_SCREENS.setupDetail(setup),
      name: setup.name, then: setup.then, layout: setup.layout, lastSeen: setup.lastSeen,
      screens: setup.screens,
      places: WLM_SCREENS.placesNow(setup),
    }))
    .sort((a, b) => (b.key === memory.current) - (a.key === memory.current) || b.lastSeen - a.lastSeen);
  const done = state.done && { count: state.done.count, layout: state.done.layout, at: state.done.at, kept: state.done.kept === true };
  return {
    mode, pro, current: memory.current, setups, offer: state.offer, done, checked: state.checked, pinned: await isPinned(),
    missing: state.missing && { count: state.missing.count, some: state.missing.some }, reopened: state.reopened, reopen: await reopening(),
    forgotten: forgottenSetup ? WLM_SCREENS.setupTitle(forgottenSetup.setup) : null,
  };
}

// Changes one setup. edit(setup) mutates it; it is not called for a missing one.
function editSetup(key, edit) {
  return inScreenQueue(async () => {
    const screens = await readScreens();
    const setup = Object.prototype.hasOwnProperty.call(screens.memory.setups, key) ? screens.memory.setups[key] : null;
    if (!setup) return { success: false, message: t('These screens are no longer remembered.') };
    const message = edit(setup, screens.memory);
    await writeScreens(screens);
    return { success: true, message };
  });
}

function renameSetup(key, rawName) {
  const name = String(rawName || '').trim().slice(0, 60);
  return editSetup(key, (setup) => {
    setup.name = name || null;
    return t('Renamed to "{name}".', { name: WLM_SCREENS.setupTitle(setup) });
  });
}

function setSetupAction(key, then, layout) {
  return editSetup(key, (setup) => {
    const before = setup.layout;
    setup.then = WLM_SCREENS.ACTIONS.includes(then) ? then : 'restore';
    setup.layout = setup.then === 'layout' ? layout : null;
    if (!setup.layout) return '';
    return t('"{layout}" opens automatically when these screens connect or Chrome starts.', { layout }) + (before && before !== layout ? ' ' + t('"{layout}" no longer does.', { layout: before }) : '');
  });
}

// Forgetting can be undone until Chrome closes.
function forgetSetup(key) {
  return editSetup(key, (setup, memory) => {
    chrome.storage.session.set({ forgottenSetup: { key, setup } });
    delete memory.setups[key];
    if (memory.current === key) memory.current = null;
    return t('Forgot "{name}".', { name: WLM_SCREENS.setupTitle(setup) });
  });
}

async function undoForgetSetup() {
  const { forgottenSetup } = await chrome.storage.session.get('forgottenSetup');
  if (!forgottenSetup) return { success: false, message: t('Nothing to undo.') };
  await inScreenQueue(async () => {
    const screens = await readScreens();
    screens.memory.setups[forgottenSetup.key] = forgottenSetup.setup;
    await writeScreens(screens);
  });
  await chrome.storage.session.remove('forgottenSetup');
  captureSoon();
  return { success: true, message: t('Remembered again.') };
}

// A renamed layout keeps opening on the screens it was linked to, and its windows.
function renameLinkedLayout(from, to) {
  return inScreenQueue(async () => {
    const screens = await readScreens();
    for (const setup of Object.values(screens.memory.setups)) if (setup.layout === from) setup.layout = to;
    WLM_SCREENS.renameLayout(screens.memory, from, to);
    await writeScreens(screens);
  });
}

// Which windows are the windows of a layout, to put it back as it was with Undo.
const ownersOf = async layout => WLM_SCREENS.ownersOf((await readScreens()).memory, layout);
function restoreOwners(layout, owners) {
  return inScreenQueue(async () => {
    const screens = await readScreens();
    WLM_SCREENS.setOwners(screens.memory, layout, owners);
    await writeScreens(screens);
  });
}

function forgetWindowOf(layout, index) {
  return inScreenQueue(async () => {
    const screens = await readScreens();
    WLM_SCREENS.removeWindowOf(screens.memory, layout, index);
    await writeScreens(screens);
  });
}

// Notes which open windows are the windows of a layout: [[index, window id]]. It
// waits for its turn, so never wait for it from inside the queue.
async function claimWindows(layout, filled) {
  if (await screenMode() === 'off') return;
  await inScreenQueue(async () => {
    const screens = await readScreens();
    const { memory, state } = screens;
    // Others that are new are left to capture(), which has to see them as new.
    const ids = new Set(filled.map(([, id]) => id));
    const known = (await sketchWindows()).filter(win => ids.has(win.id) || state.ids[win.id]);
    // A window the layout has opened again is the one it had in that place.
    const taken = new Set(Object.values(state.ids));
    for (const [index, id] of filled) {
      const token = !state.ids[id] && Object.keys(memory.windows).find(candidate => !taken.has(candidate) && (memory.windows[candidate].of || {})[layout] === index);
      if (token) { state.ids[id] = token; taken.add(token); }
    }
    Object.assign(state.ids, WLM_SCREENS.bind(memory, state.ids, known, newToken, Date.now(), false));
    // The layout has decided where they go. One that is full screen or minimized has not been moved: it still waits.
    for (const win of known) if (ids.has(win.id) && !WLM_SCREENS.isResting(win)) delete state.held[state.ids[win.id]];
    WLM_SCREENS.claimWindows(memory, state.ids, layout, filled);
    await writeScreens(screens);
  });
}

async function setScreenMode(mode) {
  if (!SCREEN_MODES.includes(mode)) return { success: false, message: t('Unknown setting.') };
  await chrome.storage.sync.set({ screenMode: mode });
  if (mode === 'off') {
    await inScreenQueue(async () => {
      const screens = await readScreens();
      Object.assign(screens.state, { offer: null, done: null, missing: null, reopened: null, checked: null, changed: false, held: {} });
      screens.memory.current = null;
      await writeScreens(screens);
      await showBadge(screens.state);
    });
  } else {
    captureSoon();
  }
  return { success: true, message: '' };
}

// ---- Events -------------------------------------------------------------

chrome.system.display.onDisplayChanged.addListener(() => {
  clearTimeout(captureTimer); // whatever moved in the last second may be the system's doing
  screensMoving = true;
  captureTimer = null;
  screensChanged().then(() => { if (!settleTimer) captureSoon(); });
});

chrome.windows.onBoundsChanged.addListener((win) => {
  if (Date.now() > ignoreMovesUntil) {
    movedByHand.add(win.id);
    if (win.focused && !settleTimer) { dragged.add(win.id); noteUse(); }
  }
  if (!settleTimer) captureSoon();
});

// Changes that only a person makes. While the screens are changing the system moves and
// focuses windows too, so nothing counts then.
function noteUse() {
  if (screensMoving || settleTimer || Date.now() - lastUse < 5000) return;
  lastUse = Date.now();
  chrome.storage.session.set({ lastUse });
}
chrome.tabs.onActivated.addListener(noteUse);
chrome.tabs.onCreated.addListener(noteUse);

chrome.windows.onCreated.addListener(() => {
  noteFirst().catch(() => {});
  if (settleTimer) settleSoon(); // Chrome is reopening windows: wait for the last one
  else captureSoon();
});
chrome.windows.onRemoved.addListener(() => { if (!settleTimer) captureSoon(); });
chrome.windows.onFocusChanged.addListener((id) => { if (id !== chrome.windows.WINDOW_ID_NONE && !settleTimer) captureSoon(); });

// Windows are recognised by their pages after a restart: what they show now, not what they
// showed when they last came to the front.
chrome.tabs.onUpdated.addListener((id, { url }) => { if (url && !settleTimer) captureSoon(); });

// Without this listener the worker would not run at all when Chrome starts.
chrome.runtime.onStartup.addListener(() => {});

// Every time the worker starts. A new browser session: once Chrome has reopened
// its windows they are compared with the memory, even if the screens are the
// same. Otherwise, if the worker was stopped between a change of screens and the
// put-back, the flag it left says there is still work to do.
const begun = readScreens().then(async (screens) => {
  const { memory, state, newSession } = screens;
  if (newSession && memory.current) {
    await noteFirst().catch(() => {});
    const ids = WLM_SCREENS.sameWindows(memory, await sketchWindows());
    if (ids) { // an update of the extension, not a start of Chrome
      await inScreenQueue(async () => { const now = await readScreens(); Object.assign(now.state, { ids: { ...ids, ...now.state.ids }, since: now.state.since || Date.now() }); await writeScreens(now); });
      return settleTimer || captureSoon();
    }
  }
  if (settleTimer) return;
  if (newSession && memory.current) settleSoon(STARTUP_SETTLE_MS);
  else if (state.changed) settleSoon();
}).catch((error) => console.error('At the start:', error));
