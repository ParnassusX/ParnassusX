// Decides how to turn the windows that are open now into a saved layout with
// the least disruption: windows that already show the right pages are moved,
// tabs open elsewhere are brought over, and only what is missing is opened.
// Which pages count as the same is in lib/pages.js.
// Pure logic, no chrome.* calls. background/windows.js carries the plan out.
const WLM_ARRANGE = (() => {
  const pages = typeof require === 'function' ? require('./pages.js') : WLM_PAGES;
  const { SAME, INSIDE, SAME_SITE } = pages;
  const MIN_SCORE = 0.4;
  // The window where people keep everything is not the one a layout asks for, even if it has
  // its pages: 40 tabs do not go into the place meant for three.
  const isCrowded = (win, now) => now.tabs.length > 3 * win.tabs.length + 5;

  // How many entries two lists share. A list may repeat an entry (two tabs on
  // the same page), so entries are counted, not just looked up.
  function sharedCount(a, b) {
    const left = new Map();
    for (const key of a) left.set(key, (left.get(key) || 0) + 1);
    let shared = 0;
    for (const key of b) {
      if (left.get(key) > 0) {
        left.set(key, left.get(key) - 1);
        shared++;
      }
    }
    return shared;
  }

  // From 0 to 1. A window that holds every page of the other one scores high even
  // when it also holds more; a perfect score needs exactly the same pages.
  function similarity(a, b, shared = sharedCount(a, b)) {
    if (a.length === 0 || b.length === 0) return 0;
    return 0.6 * (shared / Math.min(a.length, b.length)) + 0.4 * (shared / (a.length + b.length - shared));
  }

  // Pairs two lists, best score first. Equal scores go to the closest pair, so
  // nothing moves further than it has to. Returns Map(index in a -> index in b).
  function pair(a, b, score, distance = () => 0, minimum = MIN_SCORE) {
    const candidates = [];
    a.forEach((x, i) => b.forEach((y, j) => {
      const s = score(x, y);
      if (s >= minimum) candidates.push({ i, j, s, d: distance(x, y) });
    }));
    candidates.sort((p, q) => q.s - p.s || p.d - q.d);
    const pairs = new Map();
    const taken = new Set();
    for (const { i, j } of candidates) {
      if (pairs.has(i) || taken.has(j)) continue;
      pairs.set(i, j);
      taken.add(j);
    }
    return pairs;
  }

  function centreDistance(a, b) {
    const values = [a.left, a.top, a.width, a.height, b.left, b.top, b.width, b.height];
    if (!values.every(Number.isFinite)) return Infinity;
    return Math.hypot(a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2);
  }

  // saved: the windows of a layout. open: [{ id, left, top, width, height, tabs: [{ id, url }] }].
  // Returns one step per saved window, in order, plus the open windows that the
  // layout does not use:
  //   { steps: [{ windowId | null, tabs: [{ tabId | null, move }] }], extras: [windowId] }
  // windowId null: the window has to be created. tabId null: the page has to be
  // opened. move: the tab is open in another window and is brought over.
  // A compact window is only matched with a compact one. Chrome does not let tabs
  // out of those, so the pages they show are not taken for other windows.
  // options:
  //   leads   where addresses have led before, from lib/pages.js
  //   owns    (savedWindow, openWindow) => the layout itself opened that window
  //   gentle  nobody asked for the layout now, it opens by itself: in a window of
  //           its own, a page that has moved on within its site is not opened again
  function plan(saved, open, { leads = new Map(), owns = () => false, gentle = false } = {}) {
    const read = pages.reader();
    const closeness = (tab, candidate) => (tab.url && candidate.url ? pages.closeness(read(tab.url), read(candidate.url), leads) : 0);

    // A page further inside the saved one counts a little less than the same page:
    // between two windows the exact one wins.
    function alike(win, other) {
      const left = new Set(win.tabs.filter(tab => tab.url));
      const free = new Set(other.tabs.filter(tab => tab.url));
      const [a, b] = [[...left], [...free]];
      let shared = 0;
      for (const [level, worth] of [[SAME, 1], [INSIDE, 0.9]]) {
        for (const tab of left) {
          for (const candidate of free) {
            if (closeness(tab, candidate) !== level) continue;
            free.delete(candidate);
            left.delete(tab);
            shared += worth;
            break;
          }
        }
      }
      return similarity(a, b, shared);
    }
    // Its own window, as long as it still shows something of the sites it was opened for.
    const isOwn = (win, now) => owns(win, now) && win.tabs.some(tab => now.tabs.some(candidate => closeness(tab, candidate) >= SAME_SITE));

    const pairs = pair(saved, open,
      (s, o) => (Boolean(s.compact) !== Boolean(o.compact) || (isCrowded(s, o) && !owns(s, o)) ? 0 : Math.max(alike(s, o), isOwn(s, o) ? MIN_SCORE : 0)),
      (s, o) => centreDistance(s, o));
    const steps = saved.map(win => ({ windowId: null, tabs: win.tabs.map(() => null) }));
    const claimed = new Set();
    const used = new Set();
    const keep = (s, win, level) => saved[s].tabs.forEach((tab, i) => {
      if (steps[s].tabs[i]) return;
      const hit = win.tabs.find(candidate => !claimed.has(candidate.id) && closeness(tab, candidate) === level);
      if (!hit) return;
      claimed.add(hit.id);
      steps[s].tabs[i] = { tabId: hit.id, move: false };
    });

    // First, every matched window keeps the pages it already shows.
    for (const [s, o] of pairs) {
      used.add(open[o].id);
      steps[s].windowId = open[o].id;
      keep(s, open[o], SAME);
    }

    // Then the missing pages come from tabs nobody needs where they are. Windows
    // outside the layout give theirs up first.
    const spare = open
      .filter(win => !win.compact)
      .sort((a, b) => used.has(a.id) - used.has(b.id))
      .flatMap(win => win.tabs.filter(tab => !claimed.has(tab.id)));
    saved.forEach((win, s) => win.tabs.forEach((tab, i) => {
      if (steps[s].tabs[i]) return;
      const at = spare.findIndex(candidate => closeness(tab, candidate) === SAME);
      if (at === -1) return;
      const [hit] = spare.splice(at, 1);
      claimed.add(hit.id);
      steps[s].tabs[i] = { tabId: hit.id, move: true };
    }));

    // Last, a page may have gone on where it is. That never takes a tab away from
    // another window.
    for (const [s, o] of pairs) {
      keep(s, open[o], INSIDE);
      if (gentle && isOwn(saved[s], open[o])) keep(s, open[o], SAME_SITE);
    }
    for (const step of steps) step.tabs = step.tabs.map(tab => tab || { tabId: null, move: false });

    const extras = open
      .filter(win => !used.has(win.id) && !(win.tabs.length > 0 && win.tabs.every(tab => claimed.has(tab.id))))
      .map(win => win.id);
    return { steps, extras };
  }

  return { MIN_SCORE, similarity, pair, plan };
})();

if (typeof module !== 'undefined') module.exports = WLM_ARRANGE;
