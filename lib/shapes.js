// Ready-made layouts and the screens they are made for. A template describes its
// windows as parts of a screen. Here it is matched with the screens connected now,
// wherever they stand, and turned into a layout for them. Pure logic, no chrome.*
// calls.
//
// template: { id, name, what, job, screens: [{ left, top, width, height, primary }],
//             windows: [{ screen, x, y, w, h, compact, role, pages: [{ url, title }] }] }
// x, y, w, h go from 0 to 1. The first window is the one to have before your eyes.
const WLM_SHAPES = (() => {
  // An ordinary Chrome window does not get narrower than this. On Windows it stops at
  // 516, but 14 of those are a border that cannot be seen. Opera's stops at 676: thirds
  // of a Full HD screen still go, 22 pixels one over the other.
  const MIN_ORDINARY_PX = typeof I18N === 'object' && I18N.browser() === 'Opera' ? 640 : 500;
  const MAX_SCREENS = 4; // more are not tried: the combinations explode
  // A page needs this much to be read without scrolling both ways (WCAG 1.4.10), under
  // the tabs and the address bar of an ordinary window.
  const PAGE = { width: 320, height: 256 };
  const BARS_PX = 88;

  // tall: turned on its side. wide: 21:9. very-wide: 32:9, two screens in one, or the
  // long low bar that some keep under the monitor.
  function formOf({ width, height }) {
    const ratio = width / height;
    if (ratio < 1) return 'tall';
    if (ratio < 2) return 'standard';
    return ratio < 3 ? 'wide' : 'very-wide';
  }

  // As Chrome sees it, after the zoom of the system: a 15 inch laptop is small, a
  // 27 inch monitor is large, whatever their pixels.
  function sizeOf({ width, height }) {
    const long = Math.max(width, height);
    const form = formOf({ width, height });
    if (form === 'wide') return long < 3000 ? 1 : 2;
    if (form === 'very-wide') return height < 1000 ? 0 : 2;
    return long < 1700 ? 0 : long < 2300 ? 1 : 2;
  }

  const areaOf = display => display.workArea || display.bounds;
  const boundsOf = display => display.bounds || display.workArea;

  function permutations(items, count) {
    if (count === 0) return [[]];
    return items.flatMap((item, i) => permutations(items.filter((_, j) => j !== i), count - 1).map(rest => [item, ...rest]));
  }

  const centre = area => ({ x: area.left + area.width / 2, y: area.top + area.height / 2 });
  // Is b on the same side of a in both? Only what is clearly beside or above counts.
  function sameSide(a, b, c, d) {
    const side = (from, to) => {
      const dx = centre(to).x - centre(from).x;
      const dy = centre(to).y - centre(from).y;
      return Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : 2 * Math.sign(dy);
    };
    return side(a, b) === side(c, d);
  }

  // The display somebody means by "the laptop" or "the monitor above" (the words of
  // lib/describe.js). null when there is none like that. No word: the main one.
  function displayFor(word, displays) {
    const main = displays.find(display => display.isPrimary) || displays[0];
    if (!word) return main;
    const others = displays.filter(display => display !== main);
    const most = measure => [...displays].sort((a, b) => measure(b) - measure(a))[0];
    const size = display => boundsOf(display).width * boundsOf(display).height;
    // Clearly on that side of another one, with nothing further on that side. Two monitors
    // in a row are not one above the other, even if one is taller.
    const beyond = (start, length, before) => {
      const ends = display => boundsOf(display)[start] + boundsOf(display)[length] * 0.8;
      const comesFirst = (a, b) => ends(a) <= boundsOf(b)[start];
      const isBeyond = (a, b) => (before ? comesFirst(a, b) : comesFirst(b, a));
      return displays.filter(display => displays.some(other => isBeyond(display, other)) && !displays.some(other => isBeyond(other, display)))
        .sort((a, b) => size(b) - size(a))[0] || null;
    };
    if (displays.length < 2) return null;
    switch (word) {
      case 'laptop': return displays.find(display => display.isInternal) || most(display => -size(display));
      case 'big': return most(size);
      case 'second': return others[0];
      case 'third': return others[1] || null;
      case 'left': return beyond('left', 'width', true);
      case 'right': return beyond('left', 'width', false);
      case 'above': return beyond('top', 'height', true);
      case 'below': return beyond('top', 'height', false);
      default: return null;
    }
  }

  // Can a page be read there? One with several pages needs the tabs of an ordinary window.
  function isReadable(win, area) {
    const [width, height] = [win.w * area.width, win.h * area.height];
    const ordinary = width >= MIN_ORDINARY_PX && !win.compact;
    return width >= PAGE.width && height - (ordinary ? BARS_PX : 0) >= PAGE.height && (ordinary || win.compact || win.pages.length <= 1);
  }

  // How well a template suits these displays, and which display stands for each of
  // its screens. null when it needs a screen that is not there, or when in one of its
  // windows nobody could read.
  // Returns { score, same, displays }. same: made for this kind of desk. A laptop stands
  // only for a laptop, among monitors one size more or less does not matter. One for a
  // television never is: nobody can tell a television from a monitor of its size.
  function fit(template, displays) {
    const wanted = template.screens;
    if (wanted.length > displays.length || displays.length === 0) return null;
    let best = null;
    for (const chosen of permutations(displays.slice(0, MAX_SCREENS), wanted.length)) {
      if (!chosen.every((display, i) => formOf(boundsOf(display)) === formOf(wanted[i]))) continue;
      if (!template.windows.every(win => isReadable(win, areaOf(chosen[win.screen])))) continue;
      let score = 0;
      let same = wanted.length === displays.length && !template.tv;
      chosen.forEach((display, i) => {
        const [mine, its] = [sizeOf(boundsOf(display)), sizeOf(wanted[i])];
        score += 4 - Math.abs(mine - its) * 2;
        if (mine !== its && Math.min(mine, its) === 0) same = false;
        if (Boolean(display.isPrimary) === Boolean(wanted[i].primary)) score += 0.5;
        if (i > 0 && sameSide(wanted[0], wanted[i], boundsOf(chosen[0]), boundsOf(display))) score += 0.5;
      });
      score = score / wanted.length - 3 * (displays.length - wanted.length);
      if (!best || score > best.score) best = { score, same, displays: chosen };
    }
    return best;
  }

  // The ways to divide one screen that are used every day, without pages: for the windows
  // that are open. Only those in which every window can be an ordinary one.
  // Returns [{ id, windows: [{ x, y, w, h }] }]; the first window is for the one in use.
  function divisions(display) {
    const [THIRD, HALF] = [1 / 3, 0.5];
    const columns = (...widths) => widths.map((w, i) => ({ x: widths.slice(0, i).reduce((a, b) => a + b, 0), y: 0, w, h: 1 }));
    const grid = (nx, ny) => Array.from({ length: nx * ny }, (_, i) => ({ x: (i % nx) / nx, y: Math.floor(i / nx) / ny, w: 1 / nx, h: 1 / ny }));
    const turned = windows => windows.map(({ x, y, w, h }) => ({ x: y, y: x, w: h, h: w }));
    const lying = {
      halves: columns(HALF, HALF),
      'large-and-narrow': columns(2 * THIRD, THIRD),
      thirds: columns(THIRD, THIRD, THIRD),
      'one-and-two': [{ x: 0, y: 0, w: HALF, h: 1 }, { x: HALF, y: 0, w: HALF, h: HALF }, { x: HALF, y: HALF, w: HALF, h: HALF }],
      'centre-and-sides': [{ x: 0.25, y: 0, w: HALF, h: 1 }, { x: 0, y: 0, w: 0.25, h: 1 }, { x: 0.75, y: 0, w: 0.25, h: 1 }],
      quarters: grid(2, 2),
    };
    const form = formOf(boundsOf(display));
    const wide = form === 'wide' || form === 'very-wide';
    const names = ['halves', 'large-and-narrow', 'thirds', wide ? 'centre-and-sides' : 'one-and-two', 'quarters'];
    const area = areaOf(display);
    return names.map(id => ({ id, windows: form === 'tall' ? turned(lying[id]) : lying[id] }))
      .filter(({ windows }) => windows.every(win => Math.round(win.w * area.width) >= MIN_ORDINARY_PX && win.h * area.height >= PAGE.height + BARS_PX));
  }

  // The template as a layout for these displays. A window that comes out narrower
  // than Chrome allows becomes a compact one.
  function place(template, displays) {
    const windows = template.windows.map((win, i) => {
      const area = areaOf(displays[win.screen]);
      const [left, right] = [win.x, win.x + win.w].map(part => Math.round(area.left + part * area.width));
      const [top, bottom] = [win.y, win.y + win.h].map(part => Math.round(area.top + part * area.height));
      return {
        left, top, width: right - left, height: bottom - top, state: 'normal', focused: i === 0,
        displayId: displays[win.screen].id,
        ...(win.compact || (right - left < MIN_ORDINARY_PX && win.pages.length <= 1) ? { compact: true } : {}),
        ...(win.label ? { label: win.label } : {}),
        tabs: win.pages.map((page, j) => ({ url: page.url, title: page.title || '', active: j === 0, pinned: false })),
      };
    });
    return { windows, displays: displays.map(({ id, isPrimary, bounds, workArea }) => ({ id, isPrimary, bounds, workArea })) };
  }

  // The template on the screens it was drawn for, to show it or to keep it for later.
  function asDrawn(template) {
    return place(template, template.screens.map((screen, i) => {
      const { left, top, width, height } = screen;
      return { id: `ref${i}`, isPrimary: screen.primary === true, bounds: { left, top, width, height }, workArea: { left, top, width, height } };
    }));
  }

  // Which of the windows open now goes into which place. What a page is for decides
  // first: mail where the template has mail. Whoever is left over takes the places in
  // order, the window in use before the others. If the windows are not enough, tabs
  // come out of them: those that the place is made for, then the ones used last of the
  // window in use. The tab in view and pinned tabs stay where they are. Narrow places
  // are for compact windows, so ordinary ones skip them.
  // places: see place(). windows: [{ id, tabs: [{ id, url, active, pinned, lastAccessed }] }],
  // the one in use first. kindOf: WLM_SITES.kindOf. areClose: WLM_SITES.areClose.
  // Returns [{ place, windowId }] or [{ place, tabId }].
  function assign(places, windows, { kindOf = () => null, areClose = () => false } = {}) {
    if (!windows.length) return [];
    const free = places.map(({ width, tabs = [] }, i) => ({ i, width, wants: new Set(tabs.map(({ url }) => kindOf(url)).filter(Boolean)) }))
      .filter(place => place.width >= MIN_ORDINARY_PX);
    const taken = new Map(); // place -> { windowId } or { tabId }
    const give = (place, what) => { taken.set(place.i, { place: place.i, ...what }); free.splice(free.indexOf(place), 1); };

    // 3: the page in view is what the place wants. 2: one behind it is. 1: something close.
    const suits = ({ wants }, tabs) => {
      const kinds = tabs.map(({ url }) => kindOf(url)).filter(Boolean);
      const front = kindOf((tabs.find(tab => tab.active) || tabs[0] || {}).url);
      if (wants.has(front)) return 3;
      if (kinds.some(kind => wants.has(kind))) return 2;
      return front && [...wants].some(kind => areClose(kind, front)) ? 1 : 0;
    };
    let waiting = [...windows];
    for (const least of [3, 2, 1]) {
      for (const win of [...waiting]) {
        const place = free.find(candidate => suits(candidate, win.tabs) >= least);
        if (!place) continue;
        give(place, { windowId: win.id });
        waiting = waiting.filter(other => other !== win);
      }
    }
    // The one in use is never left out, even if every place has found something better.
    if (waiting[0] === windows[0] && free.length === 0 && taken.size) {
      const last = Math.max(...taken.keys());
      taken.set(last, { place: last, windowId: windows[0].id });
      waiting = [];
    }
    while (waiting.length && free.length) give(free[0], { windowId: waiting.shift().id });

    const loose = win => win.tabs.filter(tab => !tab.active && !tab.pinned).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    const used = new Set();
    for (const place of [...free]) {
      const tab = windows.flatMap(loose).find(({ id, url }) => !used.has(id) && place.wants.has(kindOf(url)));
      if (tab) { used.add(tab.id); give(place, { tabId: tab.id }); }
    }
    for (const tab of loose(windows[0])) {
      if (!free.length) break;
      if (!used.has(tab.id)) give(free[0], { tabId: tab.id });
    }
    return [...taken.values()].sort((a, b) => a.place - b.place);
  }

  return { MIN_ORDINARY_PX, formOf, sizeOf, displayFor, fit, divisions, place, asDrawn, assign };
})();

if (typeof module !== 'undefined') module.exports = WLM_SHAPES;
