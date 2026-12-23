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
//   changed: the screens changed and the windows have not been dealt with yet
//   offer:   { count, layout, at }          waiting for a click (Ask, or no Pro)
//   done:    { count, layout, at, before }  the last put-back, for Undo
// }

const SETTLE_MS = 1500;            // monitors come up one at a time
const STARTUP_SETTLE_MS = 3000;    // Chrome is still reopening its windows
const CAPTURE_MS = 1000;
const PUT_BACK_ROUNDS = [0, 700, 1800]; // the system may still be moving windows
const SCREEN_MODES = ['auto', 'ask', 'off'];

let captureTimer = null;
let settleTimer = null;
let ignoreMovesUntil = 0;          // our own moves are not the user's
const movedByHand = new Set();

let screenQueue = Promise.resolve();
function inScreenQueue(task) {
  const run = screenQueue.then(task);
  screenQueue = run.catch(error => console.error('Screen memory:', error.message));
  return run;
}

async function screenMode() {
  const { screenMode: mode } = await chrome.storage.sync.get({ screenMode: 'auto' }).catch(() => ({ screenMode: 'auto' }));
  return SCREEN_MODES.includes(mode) ? mode : 'auto';
}

async function readScreens() {
  const [local, session] = await Promise.all([chrome.storage.local.get('screenMemory'), chrome.storage.session.get('screenState')]);
  return {
    memory: WLM_SCREENS.readMemory(local.screenMemory),
    state: { ids: {}, held: {}, changed: false, offer: null, done: null, ...session.screenState },
    newSession: !session.screenState,
  };
}

async function writeScreens({ memory, state }) {
  WLM_SCREENS.prune(memory, Date.now());
  await Promise.all([chrome.storage.local.set({ screenMemory: memory }), chrome.storage.session.set({ screenState: state })]);
}

const newToken = () => crypto.randomUUID().slice(0, 8);
const sketchWindows = async () => (await movableWindows()).map(WLM_SCREENS.sketch);

// The number on the icon says how many windows are waiting for a click.
async function showBadge(offer) {
  await chrome.action.setBadgeBackgroundColor({ color: '#b45309' });
  await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setBadgeText({ text: offer ? String(offer.count || '•') : '' });
}

// ---- Remembering --------------------------------------------------------

function captureSoon() {
  clearTimeout(captureTimer);
  captureTimer = setTimeout(() => { captureTimer = null; capture(); }, CAPTURE_MS);
}

async function capture() {
  if (settleTimer || await screenMode() === 'off') return;
  await inScreenQueue(async () => {
    const screens = await readScreens();
    const { memory, state } = screens;
    const displays = await chrome.system.display.getInfo();
    const key = WLM_SCREENS.setupKey(memory, displays);
    if (memory.current !== null && key !== memory.current) {
      // The change was missed, for instance because the computer was asleep.
      // The windows are no longer where the user left them: do not store that.
      state.changed = true;
      await writeScreens(screens);
      settleSoon();
      return;
    }
    memory.current = key;
    WLM_SCREENS.touchSetup(memory, key, displays, Date.now());
    let windows = await sketchWindows();
    state.ids = WLM_SCREENS.bind(memory, state.ids, windows, newToken, Date.now());

    // A window the user had minimized, or that was full screen, when the screens
    // changed goes to its place now that the user has come back to it.
    const woken = windows.filter(win => !WLM_SCREENS.isResting(win) && state.held[state.ids[win.id]] === 'waiting');
    if (woken.length) {
      const { back } = WLM_SCREENS.planPutBack(memory, key, woken, state.ids, displays);
      await moveWindows(back, [0, 300]);
      ignoreMovesUntil = Date.now() + CAPTURE_MS;
      for (const win of woken) delete state.held[state.ids[win.id]];
      windows = await sketchWindows();
    }
    for (const win of windows) {
      if (movedByHand.has(win.id) && state.held[state.ids[win.id]] === 'failed') delete state.held[state.ids[win.id]];
    }
    movedByHand.clear();

    WLM_SCREENS.noteOpen(memory, windows, state.ids);
    // While an offer is waiting the memory holds the good places. Storing where
    // the windows are now would throw them away.
    if (!state.offer) WLM_SCREENS.recordPlaces(memory, key, windows, state.ids, Date.now(), state.held);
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
    const windows = await sketchWindows();
    memory.current = key;
    state.ids = WLM_SCREENS.bind(memory, state.ids, windows, newToken, Date.now());
    WLM_SCREENS.noteHidden(memory, windows, state.ids);
    Object.assign(state, { changed: false, offer: null, done: null, held: {} });

    const plan = WLM_SCREENS.planPutBack(memory, key, windows, state.ids, displays);
    for (const token of plan.waiting) state.held[token] = 'waiting';
    await moveWindows(plan.rescue, [0]); // a window out of sight helps nobody

    const layout = await linkedLayout(setup);
    const wanted = setup.then !== 'nothing' && (plan.back.length > 0 || layout);
    if (wanted && await screenMode() === 'auto' && (await proStatus()).automatic) {
      await putBack(screens, plan.back, windows, layout, PUT_BACK_ROUNDS);
    } else if (wanted) {
      state.offer = { count: plan.back.length, layout, at: Date.now() };
    }
    await writeScreens(screens);
    await showBadge(state.offer);
  });
  captureSoon();
}

// The layout the user wants on this setup, if it still exists.
async function linkedLayout(setup) {
  if (setup.then !== 'layout' || !setup.layout) return null;
  const { presets = {} } = await chrome.storage.local.get('presets');
  return Object.prototype.hasOwnProperty.call(presets, setup.layout) ? setup.layout : null;
}

// Moves the windows and notes where they were, so it can be undone. A window
// that refuses to move keeps its remembered place for the next time.
async function putBack({ state }, moves, windows, layout, rounds) {
  const appliedBefore = layoutsApplied;
  const failed = await moveWindows(moves, rounds, () => layoutsApplied === appliedBefore);
  ignoreMovesUntil = Date.now() + CAPTURE_MS;
  for (const move of failed) state.held[move.token] = 'failed';
  const moved = moves.filter(move => !failed.includes(move));
  const before = moved.map(({ id }) => {
    const { left, top, width, height, state: windowState } = windows.find(win => win.id === id);
    return { id, to: { left, top, width, height, state: windowState } };
  });
  // The layout never closes anything here: nobody is watching.
  if (layout) await applyPreset(layout, { behavior: 'arrange', raise: false });
  state.done = { count: moved.length, layout, at: Date.now(), before };
  state.offer = null;
  if (moved.length || layout) await startTrial();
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
    await putBack(screens, plan.back, windows, state.offer.layout, [0, 400]);
    await writeScreens(screens);
    await showBadge(null);
    return { success: true, message: t('Back in place: {windows}.', { windows: I18N.count(state.done.count, 'window') }) };
  });
  captureSoon();
  return response;
}

// "Keep as is": the way the windows are now becomes what is remembered.
async function dismissOffer() {
  await inScreenQueue(async () => {
    const screens = await readScreens();
    screens.state.offer = null;
    await writeScreens(screens);
    await showBadge(null);
  });
  await capture();
  return { success: true, message: t('Kept. This is now how your windows are remembered here.') };
}

async function undoPutBack() {
  const response = await inScreenQueue(async () => {
    const screens = await readScreens();
    const { done } = screens.state;
    if (!done) return { success: false, message: t('Nothing to undo.') };
    if (done.layout) await undoLastApply();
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
  const [{ memory, state }, mode, pro] = await Promise.all([readScreens(), screenMode(), proStatus()]);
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
  const done = state.done && { count: state.done.count, layout: state.done.layout, at: state.done.at };
  return { mode, pro, current: memory.current, setups, offer: state.offer, done };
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
    setup.then = WLM_SCREENS.ACTIONS.includes(then) ? then : 'restore';
    setup.layout = setup.then === 'layout' ? layout : null;
    return '';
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

// A renamed layout keeps opening on the screens it was linked to.
function renameLinkedLayout(from, to) {
  return inScreenQueue(async () => {
    const screens = await readScreens();
    for (const setup of Object.values(screens.memory.setups)) if (setup.layout === from) setup.layout = to;
    await writeScreens(screens);
  });
}

async function setScreenMode(mode) {
  if (!SCREEN_MODES.includes(mode)) return { success: false, message: t('Unknown setting.') };
  await chrome.storage.sync.set({ screenMode: mode });
  if (mode === 'off') {
    await inScreenQueue(async () => {
      const screens = await readScreens();
      Object.assign(screens.state, { offer: null, done: null, changed: false, held: {} });
      screens.memory.current = null;
      await writeScreens(screens);
      await showBadge(null);
    });
  } else {
    captureSoon();
  }
  return { success: true, message: '' };
}

// ---- Events -------------------------------------------------------------

chrome.system.display.onDisplayChanged.addListener(() => {
  clearTimeout(captureTimer); // whatever moved in the last second may be the system's doing
  captureTimer = null;
  screensChanged().then(() => { if (!settleTimer) captureSoon(); });
});

chrome.windows.onBoundsChanged.addListener((win) => {
  if (Date.now() > ignoreMovesUntil) movedByHand.add(win.id);
  if (!settleTimer) captureSoon();
});

chrome.windows.onCreated.addListener(() => {
  if (settleTimer) settleSoon(); // Chrome is reopening windows: wait for the last one
  else captureSoon();
});
chrome.windows.onRemoved.addListener(() => { if (!settleTimer) captureSoon(); });
chrome.windows.onFocusChanged.addListener((id) => { if (id !== chrome.windows.WINDOW_ID_NONE && !settleTimer) captureSoon(); });

// Without this listener the worker would not run at all when Chrome starts.
chrome.runtime.onStartup.addListener(() => {});

// Every time the worker starts. A new browser session: once Chrome has reopened
// its windows they are compared with the memory, even if the screens are the
// same. Otherwise, if the worker was stopped between a change of screens and the
// put-back, the flag it left says there is still work to do.
readScreens().then(({ memory, state, newSession }) => {
  if (settleTimer) return;
  if (newSession && memory.current) settleSoon(STARTUP_SETTLE_MS);
  else if (state.changed) settleSoon();
});
