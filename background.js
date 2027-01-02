// The service worker: keeps the saved layouts and routes messages. Windows are
// moved in background/windows.js, screens are watched in background/screens.js.
importScripts(
  'lib/config.js', 'lib/i18n.js', 'locales/it.js',
  'lib/pages.js', 'lib/sites.js', 'lib/programs.js', 'lib/layout.js', 'lib/arrange.js', 'lib/shapes.js', 'lib/screens.js', 'lib/pro.js',
  'background/windows.js', 'background/programs.js', 'background/license.js', 'background/screens.js', 'background/reopen.js', 'background/consent.js', 'background/elsewhere.js',
);

const UNDO_LIMIT = 10;

// Every read-modify-write of presets, undo log and shortcut slots goes through
// this queue. Without it, messages that arrive together overwrite each other
// (verified in docs/ROAST.md, round 1).
let storeQueue = Promise.resolve();

function serialized(task) {
  const run = storeQueue.then(task);
  storeQueue = run.catch(() => {});
  return run;
}

// Runs `mutate` on the presets. When the mutation succeeds and returns an
// undoLabel, a snapshot of the previous presets is pushed on the undo log.
function updatePresetStore(mutate) {
  return serialized(async () => {
    const data = await chrome.storage.local.get(['presets', 'undoLog']);
    const presets = data.presets || {};
    const before = JSON.parse(JSON.stringify(presets));
    const result = mutate(presets, Date.now());
    if (!result.ok) return result;

    let log = Array.isArray(data.undoLog) ? data.undoLog : [];
    if (result.undoLabel) {
      const { undoLabel: label, renamed, windowsOf: layout } = result;
      log = [{ label, at: Date.now(), presets: before, ...(renamed ? { renamed } : {}), ...(layout ? { layout, owners: await ownersOf(layout) } : {}) }, ...log];
    }
    // The log is capped by size, not only by count. If the newest snapshot does
    // not fit, the log is emptied: keeping only older snapshots would let Undo
    // silently revert this change as well.
    const presetsBytes = JSON.stringify(presets).length;
    log = WLM.trimUndoLog(log, WLM.undoBudget(presetsBytes), UNDO_LIMIT);
    if (result.undoLabel && log.length === 0) {
      result.message += ' ' + t('This change is too large to undo.');
    }

    try {
      await chrome.storage.local.set({ presets, undoLog: log });
    } catch (error) {
      // Out of space: the edit matters more than its history. Retry without it.
      try {
        await chrome.storage.local.set({ presets, undoLog: [] });
        result.message += ' ' + t('Undo history was cleared because storage is nearly full.');
      } catch (retryError) {
        return { ok: false, message: t('Storage is full. Export and delete some layouts, then try again.') };
      }
    }
    return result;
  });
}

// windowsOf: the layout whose windows change, and with them which open window is which.
function undoable(label, result, windowsOf) {
  return result.ok ? { ...result, undoLabel: label, windowsOf } : result;
}

const renaming = (result, { presetName, newName }) => (result.ok ? { ...result, renamed: [presetName, newName.trim()] } : result);

function asResponse(result) {
  return { success: result.ok, message: result.message };
}

// ---- Settings -----------------------------------------------------------

const DEFAULT_SETTINGS = { presetBehavior: 'arrange', fitToScreens: true, lazyTabs: true };

async function readSettings() {
  try {
    return await chrome.storage.sync.get(DEFAULT_SETTINGS);
  } catch (error) {
    console.error('readSettings failed, using defaults:', error.message);
    return { ...DEFAULT_SETTINGS };
  }
}

// ---- Saved layouts (called presets in the stored data) ------------------

async function getPresets() {
  const data = await chrome.storage.local.get('presets');
  const raw = data.presets || {};
  const normalized = {};
  for (const name of Object.keys(raw)) {
    const entry = WLM.normalizeStoredEntry(raw[name], 0);
    if (entry) normalized[name] = entry;
  }
  return normalized;
}

async function getShortcutSlots() {
  const data = await chrome.storage.local.get('shortcutSlots');
  return data.shortcutSlots || {};
}

async function getDisplays() {
  const displays = await chrome.system.display.getInfo();
  return {
    displays: displays.map(d => ({ id: d.id, isPrimary: d.isPrimary, bounds: d.bounds, workArea: d.workArea })),
    signature: WLM.displaySignature(displays),
  };
}

// behavior and raise are only passed when the request overrides the settings.
// gentle: it opens by itself. screens: what is remembered, when the caller has it.
async function applyPreset(presetName, { keepWindowId, behavior, raise, gentle, screens } = {}) {
  const allPresets = await getPresets();
  if (!Object.prototype.hasOwnProperty.call(allPresets, presetName)) {
    return { success: false, message: t('Layout "{name}" not found.', { name: presetName }) };
  }
  // Stored data is re-sanitized on the way out, so layouts saved before URL
  // filtering existed cannot open file: or other non-web URLs.
  const layout = WLM.sanitizeLayout(allPresets[presetName]);
  if (!layout) {
    return { success: false, message: t('Layout "{name}" has no web tabs to restore.', { name: presetName }) };
  }

  const settings = await readSettings();
  const { memory, state } = screens || await readScreens();
  const result = await applyLayout(layout, {
    name: presetName,
    own: WLM_SCREENS.ownWindows(memory, state.ids, presetName),
    gentle,
    behavior: behavior || settings.presetBehavior,
    fit: settings.fitToScreens,
    lazyTabs: settings.lazyTabs,
    keepWindowId,
    raise,
  });
  if (!result.success) return result;
  if (layout.programs) startPrograms(layout, presetName, { fit: settings.fitToScreens, raise: !gentle });

  claimWindows(presetName, result.filled).catch(() => {}); // not waited for: this may run inside its queue
  updatePresetStore(p => WLM.markUsed(p, presetName, Date.now())).catch(() => {});
  const programs = layout.programs ? ` ${t('Its programs: {programs}.', { programs: layout.programs.map(program => program.name).join(', ') })}` : '';
  return { success: true, message: `${t('Applied "{name}".', { name: presetName })} ${whatHappened(result)}${programs}`, changed: result.changed, programs: Boolean(layout.programs) };
}

// A layout that is not saved: drawn from words in the Library.
async function openOnce(layoutData, name, keepWindowId) {
  const layout = WLM.sanitizeLayout(layoutData);
  if (!layout) return { success: false, message: t('The layout could not be opened.') };
  const { lazyTabs } = await readSettings();
  const result = await applyLayout(layout, { name, behavior: 'arrange', lazyTabs, keepWindowId });
  return result.success ? { success: true, message: whatHappened(result) } : result;
}

// Which open windows are the windows of a layout: [[index, window id]]. noted: go by what
// was noted when they were opened, too, not only by the pages they show.
async function windowsOf(presetName, noted = true) {
  const layout = WLM.sanitizeLayout((await getPresets())[presetName]);
  if (!layout) return [];
  const [open, { memory, state }] = await Promise.all([movableWindows(), readScreens()]);
  const own = noted ? WLM_SCREENS.ownWindows(memory, state.ids, presetName) : new Map();
  const { steps } = WLM_ARRANGE.plan(layout.windows, open.filter(win => !win.incognito).map(comparable), { owns: (win, now) => own.get(now.id) === layout.windows.indexOf(win) });
  return steps.map((step, index) => [index, step.windowId]).filter(([, id]) => id !== null);
}

// A layout saved from the windows that are open now: those are its windows.
const claimOpenWindows = async (presetName, noted) => claimWindows(presetName, await windowsOf(presetName, noted));

// layout: as captured, when it has just been. What is not in it is said: people save a
// layout to find everything again.
function saved(presetName, response, { leftOut = {} } = {}) {
  if (!response.success) return response;
  claimOpenWindows(presetName).catch(error => console.warn('claimOpenWindows:', error.message));
  const missing = [leftOut.minimized && I18N.count(leftOut.minimized, 'minimized window'), leftOut.files && I18N.count(leftOut.files, 'local file')].filter(Boolean);
  const notes = [
    missing.length && t('Left out: {what}.', { what: missing.join(', ') }),
    leftOut.groups && t('Tab groups are not kept, only their tabs.'),
  ].filter(Boolean);
  return { ...response, message: [response.message, ...notes].join(' ') };
}

// "2 windows moved, 1 tab opened." The user sees at a glance what changed.
function whatHappened({ moved, opened, closed, spared }) {
  const parts = [
    moved && (moved === 1 ? t('1 window moved') : t('{n} windows moved', { n: moved })),
    opened && (opened === 1 ? t('1 tab opened') : t('{n} tabs opened', { n: opened })),
    closed && (closed === 1 ? t('1 window closed') : t('{n} windows closed', { n: closed })),
  ].filter(Boolean);
  const done = parts.length ? `${parts.join(', ')}.` : t('Everything was already in place.');
  return spared ? `${done} ${t('Not closed, because of files or Chrome pages that Undo could not open again: {windows}.', { windows: I18N.count(spared, 'window') })}` : done;
}

// ---- Change history (undo for preset edits) -----------------------------

async function getUndoInfo() {
  const data = await chrome.storage.local.get('undoLog');
  const top = (data.undoLog || [])[0];
  return { status: 'success', undo: top ? { label: top.label, at: top.at } : null };
}

async function undoPresetChange() {
  let undone = {};
  const response = await serialized(async () => {
    const data = await chrome.storage.local.get('undoLog');
    const log = Array.isArray(data.undoLog) ? data.undoLog : [];
    if (log.length === 0) return { status: 'error', success: false, message: t('Nothing to undo.') };
    const [top, ...rest] = log;
    await chrome.storage.local.set({ presets: top.presets, undoLog: rest });
    undone = top;
    return { status: 'success', success: true, message: t('Undone: {label}.', { label: top.label }) };
  });
  if (undone.renamed) await followName(undone.renamed[1], undone.renamed[0]);
  if (undone.layout) await restoreOwners(undone.layout, undone.owners);
  return response;
}

// The shortcut, the screens a layout is linked to and its address follow its name.
async function followName(from, to) {
  await serialized(async () => {
    const data = await chrome.storage.local.get('shortcutSlots');
    await chrome.storage.local.set({ shortcutSlots: WLM.renameInSlots(data.shortcutSlots || {}, from, to) });
  });
  await renameLinkedLayout(from, to);
  await renameLink(from, to);
}

// ---- Shortcut slots -----------------------------------------------------

function setShortcutSlot(index, presetName) {
  return serialized(async () => {
    const data = await chrome.storage.local.get(['presets', 'shortcutSlots']);
    const presets = data.presets || {};
    if (presetName !== null && !Object.prototype.hasOwnProperty.call(presets, presetName)) {
      return { status: 'error', success: false, message: t('Layout "{name}" not found.', { name: presetName }) };
    }
    const slots = WLM.assignSlot(data.shortcutSlots || {}, index, presetName);
    await chrome.storage.local.set({ shortcutSlots: slots });
    return { status: 'success', success: true, message: presetName ? t('Shortcut {index} now applies "{name}".', { index, name: presetName }) : t('Shortcut {index} cleared.', { index }) };
  });
}

// The window the user is working in.
const windowInUse = () => chrome.windows.getLastFocused({ windowTypes: ['normal'] }).then(({ id }) => id, () => undefined);

async function runShortcut(index) {
  const target = WLM.shortcutTargets(await getPresets(), await getShortcutSlots())[index];
  if (!target) return { success: false, message: t('No layout is assigned to this shortcut.') };
  return applyPreset(target, { keepWindowId: await windowInUse() });
}

// ---- Message routing ----------------------------------------------------

const chosenWindows = ({ windows }) => (Array.isArray(windows) ? windows.filter(Number.isInteger).slice(0, 200) : null);

// Vivaldi says that it is Chrome, but its own pages have addresses that Chrome does not have.
async function browserName() {
  const { browser } = await chrome.storage.local.get('browser');
  const vivaldi = browser || (I18N.browser() === 'Chrome' && (await chrome.tabs.query({})).some(tab => /^(chrome|vivaldi):\/\/vivaldi-webui\//.test(tab.url || '')));
  if (vivaldi) I18N.call('Vivaldi');
  if (vivaldi && !browser && await hasConsent()) await chrome.storage.local.set({ browser: 'Vivaldi' });
  return I18N.browser();
}

// Before the user has agreed to what is remembered, everything else is refused.
async function answer(request) {
  if (request.action === 'getConsent') return { agreed: await hasConsent(), browser: await browserName() };
  if (request.action === 'agree') return agree();
  if (!await hasConsent()) return { success: false, message: t('Click the {brand} icon and agree to what it remembers first.', { brand: WLM_CONFIG.brand }) };
  return dispatch(request);
}

function dispatch(request) {
  switch (request.action) {
    case 'captureLayout':
      return captureCurrentWindowLayout().then(async (layout) => {
        if (layout && layout.error) return { status: 'error', message: layout.error };
        // of: the layout about to be updated. Its own windows are told from the others.
        const mine = request.of ? new Set((await windowsOf(request.of)).map(([, id]) => id)) : new Set();
        return { status: 'success', layout, windows: layout.choices.map(choice => ({ ...choice, mine: mine.has(choice.id) })) };
      });
    case 'saveCurrentLayout':
      return captureCurrentWindowLayout(chosenWindows(request)).then(layout => {
        if (layout.error) return { status: 'error', success: false, message: layout.error };
        return updatePresetStore((p, now) => {
          const name = WLM.validatePresetName(request.presetName);
          return undoable(t('Saved "{name}"', { name }), WLM.addPreset(p, request.presetName, layout, now));
        }).then(asResponse).then(response => saved(WLM.validatePresetName(request.presetName), response, layout));
      });
    case 'updateCurrentLayout':
      return captureCurrentWindowLayout(chosenWindows(request)).then(async (layout) => {
        if (layout.error) return { status: 'error', success: false, message: layout.error };
        layout.programs = await programsWhereTheyAre(((await getPresets())[request.presetName] || {}).programs);
        return updatePresetStore((p, now) =>
          undoable(t('Updated "{name}"', { name: request.presetName }), WLM.updatePreset(p, request.presetName, layout, now), request.presetName)).then(asResponse).then(response => saved(request.presetName, response, layout));
      });
    case 'savePreset':
      return updatePresetStore((p, now) =>
        undoable(t('Saved "{name}"', { name: request.presetName }), WLM.addPreset(p, request.presetName, request.layoutData, now))).then(asResponse).then(response => saved(WLM.validatePresetName(request.presetName), response));
    case 'updatePreset':
      return updatePresetStore((p, now) =>
        undoable(t('Updated "{name}"', { name: request.presetName }), WLM.updatePreset(p, request.presetName, request.layoutData, now), request.presetName)).then(asResponse).then(response => saved(request.presetName, response));
    case 'renamePreset':
      return updatePresetStore((p, now) =>
        undoable(t('Renamed "{name}"', { name: request.presetName }), renaming(WLM.renamePreset(p, request.presetName, request.newName, now), request)))
        .then(async (result) => {
          if (result.ok) {
            await followName(request.presetName, request.newName.trim());
          }
          return asResponse(result);
        });
    case 'duplicatePreset':
      return updatePresetStore((p, now) => undoable(t('Duplicated "{name}"', { name: request.presetName }), WLM.duplicatePreset(p, request.presetName, now))).then(asResponse);
    case 'revertPreset':
      return updatePresetStore((p, now) =>
        undoable(t('Restored an earlier version of "{name}"', { name: request.presetName }), WLM.revertPreset(p, request.presetName, now), request.presetName))
        .then(async (result) => {
          if (result.ok) await claimOpenWindows(request.presetName, false); // its windows may be others, in another order
          return asResponse(result);
        });
    case 'removeTab':
      return updatePresetStore((p, now) =>
        undoable(t('Removed a tab from "{name}"', { name: request.presetName }), WLM.removeTab(p, request.presetName, request.windowIndex, request.tabIndex, now), request.presetName)).then(async (result) => {
        if (result.ok && result.windowGone) await forgetWindowOf(request.presetName, request.windowIndex);
        return asResponse(result);
      });
    case 'removeWindow':
      return updatePresetStore((p, now) =>
        undoable(t('Removed a window from "{name}"', { name: request.presetName }), WLM.removeWindow(p, request.presetName, request.windowIndex, now), request.presetName)).then(async (result) => {
        if (result.ok) await forgetWindowOf(request.presetName, request.windowIndex);
        return asResponse(result);
      });
    case 'setCompact':
      return updatePresetStore((p, now) =>
        undoable(t('Changed the windows of "{name}"', { name: request.presetName }), WLM.setCompact(p, request.presetName, request.windowIndex, request.compact === true, now))).then(asResponse);
    case 'installPreset':
      return updatePresetStore((p, now) => {
        const result = WLM.installPreset(p, request.presetName, request.layoutData, now, request.reference !== false);
        return result.ok ? undoable(t('Added "{name}" from the library', { name: result.name }), result) : result;
      }).then(result => ({ ...asResponse(result), name: result.name }));
    case 'deletePreset':
      return updatePresetStore((p) => {
        if (!Object.prototype.hasOwnProperty.call(p, request.presetName)) {
          return { ok: false, message: t('Layout "{name}" not found.', { name: request.presetName }) };
        }
        delete p[request.presetName];
        return undoable(t('Deleted "{name}"', { name: request.presetName }), { ok: true, message: t('Layout "{name}" deleted.', { name: request.presetName }) });
      }).then(asResponse);
    case 'getPresets':
      return Promise.all([getPresets(), chrome.storage.local.get('leads')]).then(([presets, { leads }]) => ({ status: 'success', presets, leads }));
    case 'importPresets':
      return updatePresetStore((p, now) => {
        const result = WLM.mergeImport(p, request.data, now);
        if (!result.ok) return result;
        return undoable(result.imported === 1 ? t('Imported 1 layout') : t('Imported {n} layouts', { n: result.imported }), { ...result, ok: true });
      }).then(result => {
        if (!result.ok) return { success: false, message: t('Invalid import data: expected a JSON object of layouts.') };
        return {
          success: true,
          message: (result.imported === 1 ? t('1 layout imported.') : t('{n} layouts imported.', { n: result.imported }))
            + (result.skipped > 0 ? ' ' + t('Skipped because damaged or without web pages: {n}.', { n: result.skipped }) : ''),
        };
      });
    case 'applyPreset':
      return applyPreset(request.presetName, { keepWindowId: request.keepWindowId, behavior: request.behavior });
    case 'openByLink':
      return openByLink(String(request.name || ''));
    case 'getLinks':
      return getLinks();
    case 'setWhen':
      return updatePresetStore(p => undoable(t('Changed the time of "{name}"', { name: request.presetName }), WLM.setWhen(p, request.presetName, request.when))).then(asResponse);
    case 'openLayout':
      return openOnce(request.layoutData, String(request.name || '').slice(0, 100), request.keepWindowId);
    case 'divide':
      return divideScreen(request.shape, request.keepWindowId);
    case 'useShape':
      return arrangeOpen(Array.isArray(request.places) ? request.places.slice(0, 40) : [], { name: String(request.name || '').slice(0, 100), keepWindowId: request.keepWindowId });
    case 'getProgramsState':
      return programsState();
    case 'programsAllowed':
      return programsAllowed(String(request.presetName || ''));
    case 'listPrograms':
      return openPrograms().then(windows => ({ windows }));
    case 'choosePrograms':
      return choosePrograms(request.presetName, request.windows, request.keep);
    case 'programsDone':
      return programsDone();
    case 'undoLastApply':
      return undoLastApply();
    case 'getLastSession':
      return getLastSession();
    case 'undoPresetChange':
      return undoPresetChange();
    case 'getUndoInfo':
      return getUndoInfo();
    case 'getShortcutSlots':
      return getShortcutSlots().then(slots => ({ status: 'success', slots }));
    case 'setShortcutSlot':
      return setShortcutSlot(request.index, request.presetName);
    case 'getDisplays':
      return getDisplays().then(info => ({ status: 'success', ...info }));
    case 'getScreens':
      return getScreens();
    case 'setScreenMode':
      return setScreenMode(request.mode);
    case 'putBack':
      return acceptOffer();
    case 'keepAsIs':
      return dismissOffer();
    case 'startsEmpty':
      return startsEmpty();
    case 'reopen':
      return reopenWindows();
    case 'setReopen':
      return setReopen(request.always === true);
    case 'undoPutBack':
      return undoPutBack();
    case 'renameSetup':
      return renameSetup(request.key, request.name);
    case 'setSetupAction':
      return setSetupAction(request.key, request.then, request.layout);
    case 'forgetSetup':
      return forgetSetup(request.key);
    case 'undoForgetSetup':
      return undoForgetSetup();
    case 'activateLicense':
      return activateLicense(request.key);
    case 'removeLicense':
      return removeLicense();
    default:
      return Promise.resolve({ status: 'error', message: t('Unknown action: {action}', { action: request.action }) });
  }
}

// The toolbar icon opens the popup (save and apply in two clicks); the side
// panel is for managing presets and is opened from the popup. Set on every
// start so the behaviour never depends on when onInstalled last ran.
// A browser without a side panel gets a small window instead (openPanel in lib/ui.js).
if (chrome.sidePanel) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: false })
    .catch((error) => console.error('Error setting side panel behavior:', error));
}

// After an update too, if its notice says something new.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (await hasConsent()) captureSoon();
  else if (reason === 'install' || reason === 'update') askForConsent();
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  answer(request).then(response => {
    // Every answer carries `status`; most handlers only say success or not.
    const normalized = { ...response };
    if (normalized.status === undefined) {
      normalized.status = normalized.success === false ? 'error' : 'success';
    }
    sendResponse(normalized);
  }).catch(error => {
    console.error(`Error processing action "${request.action}":`, error.message);
    sendResponse({ status: 'error', message: t('Internal error: {error}', { error: error.message }) });
  });
  return true;
});

// For what has no page of its own to speak from, such as a shortcut. Older versions of
// Chrome do not let the extension open its popup: it says it when the user does.
async function sayInPopup(message) {
  await chrome.storage.session.set({ say: { message, at: Date.now() } });
  if (chrome.action.openPopup) await chrome.action.openPopup().catch(() => {});
}

// Keyboard shortcuts: the layout the user has given to each.
const SHORTCUT_INDEX = { 'apply-preset-1': 0, 'apply-preset-2': 1, 'apply-preset-3': 2 };

chrome.commands.onCommand.addListener((command) => {
  const index = SHORTCUT_INDEX[command];
  if (index === undefined) return;
  hasConsent().then(async (yes) => {
    if (!yes) return askForConsent();
    const result = await runShortcut(index);
    if (!result.success) await sayInPopup(result.message);
  }).catch(error => console.error(`Error handling command "${command}":`, error.message));
});
