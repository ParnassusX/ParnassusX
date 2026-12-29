// Pure helpers for layouts and presets. No chrome.* calls here, so the
// logic can be unit tested with `node --test`. Loaded by background.js via
// importScripts() and by tests via require().
const WLM = (() => {
  // The translator: required in Node (tests), a global in the browser.
  const i18n = typeof require === 'function' ? require('./i18n.js') : I18N;
  const pages = typeof require === 'function' ? require('./pages.js') : WLM_PAGES;
  const programsLib = typeof require === 'function' ? require('./programs.js') : WLM_PROGRAMS;
  const sitesLib = typeof require === 'function' ? require('./sites.js') : WLM_SITES;
  const t = i18n.t;
  const ALLOWED_PROTOCOLS = ['http:', 'https:'];
  const WINDOW_STATES = ['normal', 'maximized', 'fullscreen', 'minimized'];
  const MAX_NAME_LENGTH = 100;
  const MAX_TITLE_LENGTH = 200;
  const MAX_HISTORY = 3;
  const RESERVED_NAMES = ['__proto__', 'constructor', 'prototype'];
  const MIN_WINDOW_SIZE = 100;
  const MAX_PIXELS = 100000; // no desk is larger; a file that says so is broken

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  const isPixels = value => isFiniteNumber(value) && Math.abs(value) <= MAX_PIXELS;
  const isSize = value => isPixels(value) && value > 0;

  // Only web URLs are restored. Imported files are untrusted, so file:,
  // chrome:, javascript: and the rest are dropped.
  function sanitizeUrl(value) {
    if (typeof value !== 'string' || value.length === 0) return null;
    try {
      return ALLOWED_PROTOCOLS.includes(new URL(value).protocol) ? value : null;
    } catch (e) {
      return null;
    }
  }

  function validatePresetName(name) {
    if (typeof name !== 'string') return null;
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_NAME_LENGTH) return null;
    if (RESERVED_NAMES.includes(trimmed)) return null;
    return trimmed;
  }

  const sanitizeId = id => (typeof id === 'string' || typeof id === 'number' ? String(id).slice(0, MAX_NAME_LENGTH) : undefined);

  function sanitizeRect(rect) {
    if (!rect || typeof rect !== 'object') return undefined;
    const { left, top, width, height } = rect;
    if (!isPixels(left) || !isPixels(top) || !isSize(width) || !isSize(height)) return undefined;
    return { left, top, width, height };
  }

  // Two tabs shown side by side in Chrome's Split View carry the same `split`
  // number. A number is only kept on exactly two tabs next to each other: that is
  // the only arrangement Chrome can recreate.
  function keepSplitPairs(tabs) {
    for (let i = 0; i < tabs.length; i++) {
      const id = tabs[i].split;
      if (id === undefined) { delete tabs[i].split; continue; }
      const members = tabs.filter(tab => tab.split === id).length;
      if (members === 2 && tabs[i + 1] && tabs[i + 1].split === id) { i++; continue; }
      for (const tab of tabs) if (tab.split === id) tab.split = undefined;
      delete tabs[i].split;
    }
  }

  // Returns a cleaned copy of a layout, or null when nothing usable remains.
  // Tab flags stay aligned with the tabs that survive sanitizing.
  function sanitizeLayout(layout) {
    if (!layout || typeof layout !== 'object') return null;
    if (!Array.isArray(layout.windows) || !Array.isArray(layout.displays)) return null;

    const windows = [];
    for (const win of layout.windows) {
      if (!win || typeof win !== 'object' || !Array.isArray(win.tabs)) continue;
      const tabs = win.tabs
        .map(tab => ({
          url: sanitizeUrl(tab && tab.url),
          title: tab && typeof tab.title === 'string' ? tab.title.slice(0, MAX_TITLE_LENGTH) : '',
          active: !!(tab && tab.active),
          pinned: !!(tab && tab.pinned),
          split: tab && Number.isInteger(tab.split) ? tab.split : undefined,
        }))
        .filter(tab => tab.url !== null);
      if (tabs.length === 0) continue;
      keepSplitPairs(tabs);

      windows.push({
        left: isPixels(win.left) ? win.left : undefined,
        top: isPixels(win.top) ? win.top : undefined,
        width: isSize(win.width) ? win.width : undefined,
        height: isSize(win.height) ? win.height : undefined,
        state: WINDOW_STATES.includes(win.state) ? win.state : 'normal',
        focused: win.focused === true,
        displayId: sanitizeId(win.displayId),
        // Without tabs and address bar, so there is room for one page only.
        ...(win.compact === true && tabs.length === 1 ? { compact: true } : {}),
        tabs,
      });
    }
    if (windows.length === 0) return null;

    const displays = layout.displays
      .filter(d => d && typeof d === 'object')
      .map(d => ({
        id: sanitizeId(d.id),
        isPrimary: d.isPrimary === true,
        bounds: sanitizeRect(d.bounds),
        workArea: sanitizeRect(d.workArea),
      }));

    const programs = programsLib.sanitize(layout.programs);
    return { windows, displays, ...(programs.length ? { programs } : {}) };
  }

  // Which display contains the window centre. A left/top of 0 is valid,
  // so the check is numeric rather than truthy.
  function getDisplayForWindow(win, displays) {
    const fallback = (displays.find(d => d.isPrimary) || displays[0] || {}).id ?? null;
    if (!win || !displays || displays.length === 0) return fallback;
    if (![win.left, win.top, win.width, win.height].every(isFiniteNumber)) return fallback;

    const centerX = win.left + win.width / 2;
    const centerY = win.top + win.height / 2;
    for (const display of displays) {
      const area = display.workArea || display.bounds;
      if (!area) continue;
      if (centerX >= area.left && centerX < area.left + area.width &&
          centerY >= area.top && centerY < area.top + area.height) {
        return display.id;
      }
    }
    return fallback;
  }

  // Stable fingerprint of the screen setup, so the UI can tell when the screens
  // have changed since a layout was saved. Display ids are left out on purpose:
  // the system can hand out new ones when a monitor is plugged in again.
  function displaySignature(displays) {
    return displays
      .map(d => {
        const b = d.bounds || d.workArea || {};
        return `${b.left},${b.top},${b.width},${b.height}`;
      })
      .sort()
      .join('|');
  }

  function sameRect(a, b) {
    return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
  }

  function sourceAreaFor(displayId, savedDisplays) {
    const display = savedDisplays.find(d => d.id === displayId)
      || savedDisplays.find(d => d.isPrimary)
      || savedDisplays[0];
    return display ? (display.workArea || display.bounds) || null : null;
  }

  const primaryOf = displays => displays.find(d => d.isPrimary) || displays[0];
  const centerOf = area => ({ x: area.left + area.width / 2, y: area.top + area.height / 2 });

  // Which of the screens connected now stands for the saved one, or null. The
  // place in the setup counts first, then the id, then the side it was on: a
  // layout saved with a monitor on the right goes to whatever is on the right.
  const SAME_PLACE_PX = 8;
  function matchDisplay(savedId, savedDisplays, currentDisplays) {
    if (savedId === undefined || savedId === null) return null;
    const byId = currentDisplays.find(d => String(d.id) === String(savedId)) || null;
    const saved = savedDisplays.find(d => d.id === savedId);
    if (!saved || !saved.bounds) return byId;
    const samePlace = currentDisplays.find(d => d.bounds
      && ['left', 'top', 'width', 'height'].every(k => Math.abs(d.bounds[k] - saved.bounds[k]) <= SAME_PLACE_PX));
    if (samePlace) return samePlace;
    if (byId) return byId;

    const primary = primaryOf(currentDisplays);
    const savedPrimary = primaryOf(savedDisplays);
    if (saved === savedPrimary) return primary || null;
    if (!savedPrimary.bounds || !primary || !primary.bounds) return null;
    const direction = (display, from) => {
      const a = centerOf(display.bounds);
      const b = centerOf(from.bounds);
      return Math.atan2(a.y - b.y, a.x - b.x);
    };
    const wanted = direction(saved, savedPrimary);
    let best = null;
    for (const d of currentDisplays) {
      if (d === primary || !d.bounds) continue;
      const turn = Math.abs(Math.atan2(Math.sin(direction(d, primary) - wanted), Math.cos(direction(d, primary) - wanted)));
      if (turn <= Math.PI / 3 && (!best || turn < best.turn)) best = { display: d, turn };
    }
    return best ? best.display : null;
  }

  // Maps a rectangle from one work area to another, keeping its relative
  // position and size. Used when the screens differ from the saved ones.
  function scaleRect(rect, from, to) {
    const sx = to.width / from.width;
    const sy = to.height / from.height;
    return {
      left: to.left + (rect.left - from.left) * sx,
      top: to.top + (rect.top - from.top) * sy,
      width: rect.width * sx,
      height: rect.height * sy,
    };
  }

  // Decides where a saved window goes on the current screens.
  //  - target: the screen that stands for the saved one, else the primary one.
  //  - fit: when true and the work area differs from the saved one, the window
  //    is scaled proportionally instead of keeping its absolute pixels.
  //  - the result is always clamped inside the target work area.
  function planPlacement(saved, currentDisplays, savedDisplays = [], options = {}) {
    const primary = primaryOf(currentDisplays);
    if (!primary) return null;

    const original = matchDisplay(saved.displayId, savedDisplays, currentDisplays);
    const target = original || primary;
    const area = target.workArea || target.bounds;
    if (!area) return null;

    let rect = {
      left: isFiniteNumber(saved.left) ? saved.left : 100,
      top: isFiniteNumber(saved.top) ? saved.top : 100,
      width: isFiniteNumber(saved.width) ? saved.width : 800,
      height: isFiniteNumber(saved.height) ? saved.height : 600,
    };

    const source = sourceAreaFor(saved.displayId, savedDisplays);
    if (options.fit && source && !sameRect(source, area)) {
      rect = scaleRect(rect, source, area);
    }

    const width = Math.min(Math.max(MIN_WINDOW_SIZE, rect.width), area.width);
    const height = Math.min(Math.max(MIN_WINDOW_SIZE, rect.height), area.height);
    const clampedLeft = Math.max(area.left, Math.min(rect.left, area.left + area.width - width));
    const clampedTop = Math.max(area.top, Math.min(rect.top, area.top + area.height - height));

    // Round the two edges, not the origin and size separately, so rounding
    // never pushes the far edge past the work area.
    const x1 = Math.round(clampedLeft);
    const y1 = Math.round(clampedTop);
    const x2 = Math.min(Math.round(clampedLeft + width), area.left + area.width);
    const y2 = Math.min(Math.round(clampedTop + height), area.top + area.height);

    const sameDisplay = target === original;
    const state = (!sameDisplay || saved.state === 'minimized') ? 'normal' : saved.state;

    return {
      displayId: target.id,
      left: x1,
      top: y1,
      width: x2 - x1,
      height: y2 - y1,
      state,
      sameDisplay,
    };
  }

  // ---- A layout at a set time ---------------------------------------------
  //
  // when: { days: [0-6, 0 is Sunday], minutes: since midnight }, in the time of the computer.

  function sanitizeWhen(when) {
    if (!when || typeof when !== 'object' || !Array.isArray(when.days)) return null;
    const days = [...new Set(when.days)].filter(day => Number.isInteger(day) && day >= 0 && day <= 6).sort();
    return days.length && Number.isInteger(when.minutes) && when.minutes >= 0 && when.minutes < 24 * 60 ? { days, minutes: when.minutes } : null;
  }

  // The first such moment after `now`, both in milliseconds. A Date is made for each day, so
  // the change to summer time does not move it.
  function nextOf({ days, minutes }, now) {
    const today = new Date(now);
    for (let i = 0; i <= 7; i++) {
      const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 0, minutes);
      if (days.includes(at.getDay()) && at.getTime() > now) return at.getTime();
    }
    return null;
  }

  // The next layout that has a time: { name, at }, or null.
  function nextTime(presets, now = Date.now()) {
    const times = Object.keys(presets).filter(name => presets[name].when).map(name => ({ name, at: nextOf(presets[name].when, now) }));
    return times.sort((a, b) => a.at - b.at)[0] || null;
  }

  // The layouts whose time is this one.
  const dueAt = (presets, at) => Object.keys(presets).filter(name => presets[name].when && nextOf(presets[name].when, at - 1) === at);

  // when: null takes the time away.
  function setWhen(presets, name, when) {
    if (!Object.prototype.hasOwnProperty.call(presets, name)) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };
    const clean = sanitizeWhen(when);
    if (when && !clean) return { ok: false, message: t('Choose a time and at least one day.') };
    const { when: before, ...rest } = presets[name];
    presets[name] = clean ? { ...rest, when: clean } : rest;
    return { ok: true, message: clean ? t('"{name}" opens at {time}, if Chrome is running.', { name, time: timeOf(clean) }) : t('It no longer opens at a set time.') };
  }
  const timeOf = ({ minutes }) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

  // ---- Stored preset entries (schema version 2) -------------------------
  //
  // { version: 2, windows, displays, programs?, savedAt, updatedAt, when?,
  //   history: [{savedAt, windows, displays, programs?}] }
  // history holds the previous versions, newest first, capped at MAX_HISTORY.

  // What makes a layout, without its dates and its history.
  const contentOf = ({ windows, displays, programs }) => ({ windows, displays, ...(programs && programs.length ? { programs } : {}) });

  function makeEntry(layout, now) {
    return { version: 2, ...contentOf(layout), savedAt: now, updatedAt: now, history: [] };
  }

  // The entry with something changed. What it was goes into its history.
  function changed(existing, change, now) {
    const { version, history, windows, displays, programs, ...rest } = existing;
    return {
      version: 2, ...contentOf({ windows, displays, programs, ...change }), ...rest, updatedAt: now,
      history: [{ savedAt: existing.updatedAt, ...contentOf(existing) }, ...history].slice(0, MAX_HISTORY),
    };
  }

  // Accepts both the v2 entry and the flat v1 shape that the first version stored.
  function normalizeStoredEntry(raw, now = 0) {
    const layout = sanitizeLayout(raw);
    if (!layout) return null;
    const savedAt = isFiniteNumber(raw.savedAt) ? raw.savedAt : now;
    const updatedAt = isFiniteNumber(raw.updatedAt) ? raw.updatedAt : savedAt;
    const history = Array.isArray(raw.history)
      ? raw.history.map(h => sanitizeLayout(h) && { savedAt: h.savedAt, ...sanitizeLayout(h) }).filter(Boolean).slice(0, MAX_HISTORY)
      : [];
    const entry = { version: 2, ...contentOf(layout), savedAt, updatedAt, history };
    // Library layouts are drawn for a reference screen on purpose; they are
    // scaled to whatever screen they are applied on and never flagged as changed.
    if (raw.reference === true) entry.reference = true;
    if (isFiniteNumber(raw.usedAt)) entry.usedAt = raw.usedAt;
    const when = sanitizeWhen(raw.when);
    if (when) entry.when = when;
    return entry;
  }

  function summarize(entry) {
    return {
      windows: entry.windows.length,
      tabs: entry.windows.reduce((n, w) => n + w.tabs.length, 0),
      programs: (entry.programs || []).length,
      screens: entry.displays.length,
      signature: displaySignature(entry.displays),
    };
  }

  function uniqueName(presets, base) {
    if (!Object.prototype.hasOwnProperty.call(presets, base)) return base;
    for (let i = 2; i < 1000; i++) {
      const candidate = `${base} ${i}`;
      if (!Object.prototype.hasOwnProperty.call(presets, candidate)) return candidate;
    }
    return null;
  }

  // Each function mutates `presets` only when it returns ok: true.
  function addPreset(presets, rawName, rawLayout, now = Date.now()) {
    const name = validatePresetName(rawName);
    if (!name) return { ok: false, message: t('Invalid layout name.') };
    const layout = sanitizeLayout(rawLayout);
    if (!layout) return { ok: false, message: t('The layout has no windows with web (http/https) tabs to save.') };
    if (Object.prototype.hasOwnProperty.call(presets, name)) {
      return { ok: false, message: t('Layout "{name}" already exists. Use Update to overwrite it, or pick another name.', { name }) };
    }
    presets[name] = makeEntry(layout, now);
    return { ok: true, message: t('Layout "{name}" saved.', { name }) };
  }

  function updatePreset(presets, rawName, rawLayout, now = Date.now()) {
    const name = validatePresetName(rawName);
    if (!name) return { ok: false, message: t('Invalid layout name.') };
    const layout = sanitizeLayout(rawLayout);
    if (!layout) return { ok: false, message: t('The layout has no windows with web (http/https) tabs to save.') };
    const existing = presets[name] && normalizeStoredEntry(presets[name], now);
    if (!existing) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };

    const { reference, ...own } = existing; // now it is the user's
    presets[name] = changed(own, { programs: undefined, ...layout }, now);
    return { ok: true, message: t('Layout "{name}" updated. The previous version can be restored.', { name }) };
  }

  function revertPreset(presets, name, now = Date.now()) {
    const existing = presets[name] && normalizeStoredEntry(presets[name], now);
    if (!existing) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };
    if (existing.history.length === 0) return { ok: false, message: t('Layout "{name}" has no earlier version.', { name }) };
    // Swap: the current version becomes the earlier one, so the action can be undone.
    const [previous, ...history] = existing.history;
    const { reference, ...own } = existing;
    presets[name] = changed({ ...own, history }, { programs: undefined, ...contentOf(previous) }, now);
    return { ok: true, message: t('Layout "{name}" restored to its earlier version.', { name }) };
  }

  function renamePreset(presets, from, rawTo, now = Date.now()) {
    const to = validatePresetName(rawTo);
    if (!to) return { ok: false, message: t('Invalid new name.') };
    if (!Object.prototype.hasOwnProperty.call(presets, from)) return { ok: false, message: t('Layout \"{name}\" not found.', { name: from }) };
    if (to === from) return { ok: true, message: t('Name unchanged.') };
    if (Object.prototype.hasOwnProperty.call(presets, to)) return { ok: false, message: t('A layout named "{name}" already exists.', { name: to }) };
    presets[to] = { ...presets[from], updatedAt: now };
    delete presets[from];
    return { ok: true, message: t('Renamed to "{name}".', { name: to }) };
  }

  function duplicatePreset(presets, from, now = Date.now()) {
    if (!Object.prototype.hasOwnProperty.call(presets, from)) return { ok: false, message: t('Layout \"{name}\" not found.', { name: from }) };
    const name = uniqueName(presets, t('{name} (copy)', { name: from }));
    if (!name) return { ok: false, message: t('Too many copies of this layout.') };
    const existing = normalizeStoredEntry(presets[from], now);
    presets[name] = { ...makeEntry(existing, now), version: 2 };
    return { ok: true, message: t('Created "{name}".', { name }), name };
  }

  // Adds a library preset under a unique name, so installing twice never fails.
  // reference: drawn for other screens than the ones connected now.
  function installPreset(presets, rawName, rawLayout, now = Date.now(), reference = true) {
    const base = validatePresetName(rawName);
    if (!base) return { ok: false, message: t('Invalid layout name.') };
    const name = uniqueName(presets, base);
    if (!name) return { ok: false, message: t('Too many layouts with this name.') };
    const result = addPreset(presets, name, rawLayout, now);
    if (result.ok && reference) presets[name].reference = true;
    return { ...result, name };
  }

  function mergeImport(presets, incoming, now = Date.now()) {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return { ok: false, imported: 0, skipped: 0 };
    }
    let imported = 0;
    let skipped = 0;
    for (const key of Object.keys(incoming)) {
      const name = validatePresetName(key);
      const layout = name && sanitizeLayout(incoming[key]);
      if (!layout) {
        skipped++;
        continue;
      }
      presets[name] = makeEntry(layout, now);
      imported++;
    }
    return { ok: true, imported, skipped };
  }

  // Removes one tab; a window left without tabs is removed too.
  function removeTab(presets, name, windowIndex, tabIndex, now = Date.now()) {
    const existing = presets[name] && normalizeStoredEntry(presets[name], now);
    if (!existing) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };
    const win = existing.windows[windowIndex];
    if (!win || !win.tabs[tabIndex]) return { ok: false, message: t('That tab no longer exists in this layout.') };
    const windows = existing.windows.map((w, i) => (i === windowIndex
      ? { ...w, tabs: w.tabs.filter((_, index) => index !== tabIndex) }
      : w)).filter(w => w.tabs.length > 0);
    if (windows.length === 0) return { ok: false, message: t('A layout needs at least one tab. Delete the layout instead.') };
    presets[name] = changed(existing, { windows }, now);
    return { ok: true, message: t('Tab removed. You can undo this.'), windowGone: windows.length < existing.windows.length };
  }

  function removeWindow(presets, name, windowIndex, now = Date.now()) {
    const existing = presets[name] && normalizeStoredEntry(presets[name], now);
    if (!existing) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };
    if (!existing.windows[windowIndex]) return { ok: false, message: t('That window is no longer in this layout.') };
    if (existing.windows.length === 1) return { ok: false, message: t('A layout needs at least one window. Delete the layout instead.') };
    presets[name] = changed(existing, { windows: existing.windows.filter((_, i) => i !== windowIndex) }, now);
    return { ok: true, message: t('Window removed. You can undo this.'), windowGone: true };
  }

  // Marks a preset as used now. Used to order the lists by recent use.
  function markUsed(presets, name, now = Date.now()) {
    if (!Object.prototype.hasOwnProperty.call(presets, name)) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };
    presets[name] = { ...presets[name], usedAt: now };
    return { ok: true, message: '' };
  }

  // Names ordered by most recent use, then alphabetically.
  function sortPresetNames(presets) {
    return Object.keys(presets).sort((a, b) => {
      const ua = presets[a].usedAt || 0;
      const ub = presets[b].usedAt || 0;
      return ub - ua || a.localeCompare(b);
    });
  }

  // Case-insensitive match on the preset name and on every tab's title and URL.
  function searchPresets(presets, query) {
    const q = String(query || '').trim().toLowerCase();
    const names = sortPresetNames(presets);
    if (!q) return names;
    return names.filter(name => {
      if (name.toLowerCase().includes(q)) return true;
      return presets[name].windows.some(w => w.tabs.some(t =>
        (t.title || '').toLowerCase().includes(q) || t.url.toLowerCase().includes(q)));
    });
  }

  // Keyboard shortcut slots 1-3: the layout the user has given to each, or null.
  const SLOT_COUNT = 3;
  function shortcutTargets(presets, slots = {}) {
    return Array.from({ length: SLOT_COUNT }, (_, i) => (Object.prototype.hasOwnProperty.call(presets, slots[i + 1]) ? slots[i + 1] : null));
  }

  // Puts `name` in slot `index` (1-3), removing it from any other slot.
  // Passing a null name clears the slot.
  function assignSlot(slots, index, name) {
    if (!Number.isInteger(index) || index < 1 || index > SLOT_COUNT) return { ...slots };
    const next = {};
    for (const key of Object.keys(slots)) {
      if (slots[key] !== name && Number(key) !== index) next[key] = slots[key];
    }
    if (name) next[index] = name;
    return next;
  }

  function renameInSlots(slots, from, to) {
    const next = {};
    for (const key of Object.keys(slots)) next[key] = slots[key] === from ? to : slots[key];
    return next;
  }

  // The undo log keeps whole snapshots of the presets, so it needs a size cap:
  // with a large library ten snapshots would fill chrome.storage.local (10 MB).
  // Entries are newest first. Keep the newest ones that fit; stop at the first
  // that does not, so the log never skips a change.
  const STORAGE_QUOTA_BYTES = 10 * 1024 * 1024;
  function undoBudget(presetsBytes, quota = STORAGE_QUOTA_BYTES, cap = 4 * 1024 * 1024, margin = 1024 * 1024) {
    return Math.max(0, Math.min(cap, quota - presetsBytes - margin));
  }

  function trimUndoLog(log, maxBytes, limit = 10) {
    const kept = [];
    let total = 0;
    for (const entry of log) {
      const size = JSON.stringify(entry).length;
      if (kept.length >= limit || total + size > maxBytes) break;
      kept.push(entry);
      total += size;
    }
    return kept;
  }

  // ---- Smart: what does the current layout look like? -------------------

  // Every page once, by its key.
  function pageMap(layout, read) {
    const map = new Map();
    for (const win of layout.windows) for (const tab of win.tabs) { const page = read(tab.url); map.set(page.key, page); }
    return map;
  }

  // Finds the saved preset the current windows are closest to, by the share of
  // pages they have in common (Jaccard). Returns null when nothing overlaps.
  // `added` and `removed` count pages only in the current layout or only in the
  // preset. leads: where addresses have led before, see lib/pages.js.
  function matchPreset(currentLayout, presets, leads = new Map()) {
    const layout = sanitizeLayout(currentLayout);
    if (!layout) return null;
    const read = pages.reader();
    const current = pageMap(layout, read);
    let best = null;
    for (const name of Object.keys(presets)) {
      const other = pageMap(presets[name], read);
      const news = [...current.values()].filter(page => !other.has(page.key));
      let shared = current.size - news.length;
      for (const page of other.values()) {
        if (current.has(page.key)) continue;
        const at = news.findIndex(candidate => pages.closeness(page, candidate, leads) >= pages.INSIDE);
        if (at === -1) continue;
        news.splice(at, 1); // it has only gone on to another address
        shared++;
      }
      const union = current.size + other.size - shared;
      const score = union === 0 ? 0 : shared / union;
      if (score > 0 && (!best || score > best.score)) {
        best = { name, score, added: current.size - shared, removed: other.size - shared };
      }
    }
    return best;
  }

  // A readable default name from what is open: the two most common sites.
  const COMPOUND_SECOND_LEVEL = ['co', 'com', 'org', 'net', 'gov', 'ac', 'edu'];
  function siteLabel(hostname) {
    const parts = hostname.replace(/^www\./, '').split('.');
    const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return hostname;
    if (parts.length < 2) return capitalize(parts[0]);
    const tld = parts[parts.length - 1];
    const second = parts[parts.length - 2];
    const label = tld.length === 2 && COMPOUND_SECOND_LEVEL.includes(second) && parts.length >= 3
      ? parts[parts.length - 3]
      : second;
    return capitalize(label);
  }

  function suggestName(layout) {
    const clean = sanitizeLayout(layout);
    if (!clean) return t('Layout');
    const counts = new Map();
    for (const win of clean.windows) {
      for (const tab of win.tabs) {
        let label;
        try { label = sitesLib.nameOf(tab.url) || siteLabel(new URL(tab.url).hostname); } catch (e) { continue; }
        if (label) counts.set(label, (counts.get(label) || 0) + 1);
      }
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([label]) => label);
    return top.length ? top.join(' + ') : t('Layout');
  }

  // Makes one window of a layout compact, or an ordinary one again. windowIndex
  // null: every window that shows a single page.
  function setCompact(presets, name, windowIndex, compact, now = Date.now()) {
    const existing = Object.prototype.hasOwnProperty.call(presets, name) && normalizeStoredEntry(presets[name], now);
    if (!existing) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };
    const chosen = (w, i) => w.tabs.length === 1 && (windowIndex === null || i === windowIndex);
    if (!existing.windows.some(chosen)) return { ok: false, message: t('Only a window with a single page can be compact.') };
    const windows = existing.windows.map((w, i) => {
      if (!chosen(w, i)) return w;
      const { compact: before, ...rest } = w;
      return compact ? { ...rest, compact: true } : rest;
    });
    presets[name] = changed(existing, { windows }, now);
    return { ok: true, message: compact ? t('Compact from the next time you apply it.') : t('With tabs and address bar from the next time you apply it.') };
  }

  // Which other programs belong to a layout, and where they go: see lib/programs.js.
  function setPrograms(presets, name, programs, now = Date.now()) {
    const existing = Object.prototype.hasOwnProperty.call(presets, name) && normalizeStoredEntry(presets[name], now);
    if (!existing) return { ok: false, message: t('Layout \"{name}\" not found.', { name: name }) };
    presets[name] = changed(existing, { programs: programsLib.sanitize(programs) }, now);
    return { ok: true, message: t('Programs of "{name}" saved.', { name }) };
  }

  // Which web address a window is mostly about, for colouring its thumbnail.
  function windowSite(win) {
    for (const tab of win.tabs || []) {
      try { return siteLabel(new URL(tab.url).hostname); } catch (e) { /* next tab */ }
    }
    return '';
  }

  function compactSummary(entry) {
    const windows = entry.windows.length;
    const tabs = entry.windows.reduce((n, w) => n + w.tabs.length, 0);
    const programs = (entry.programs || []).length;
    return [i18n.count(windows, 'window'), i18n.count(tabs, 'tab'), programs && i18n.count(programs, 'program')].filter(Boolean).join(' · ');
  }

  return {
    MAX_HISTORY,
    sanitizeUrl,
    validatePresetName,
    sanitizeLayout,
    getDisplayForWindow,
    displaySignature,
    matchDisplay,
    planPlacement,
    normalizeStoredEntry,
    summarize,
    addPreset,
    updatePreset,
    revertPreset,
    renamePreset,
    duplicatePreset,
    installPreset,
    mergeImport,
    removeTab,
    removeWindow,
    setCompact,
    setPrograms,
    setWhen,
    nextTime,
    dueAt,
    timeOf,
    markUsed,
    sortPresetNames,
    searchPresets,
    shortcutTargets,
    assignSlot,
    renameInSlots,
    compactSummary,
    matchPreset,
    urlKey: pages.urlKey,
    suggestName,
    windowSite,
    siteLabel,
    undoBudget,
    trimUndoLog,
    STORAGE_QUOTA_BYTES,
    uniqueName,
    SLOT_COUNT,
  };
})();

if (typeof module !== 'undefined') module.exports = WLM;
