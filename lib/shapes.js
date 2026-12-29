// Ready-made layouts and the screens they are made for. A template describes its
// windows as parts of a screen. Here it is matched with the screens connected now,
// wherever they stand, and turned into a layout for them. Pure logic, no chrome.*
// calls.
//
// template: { id, name, what, job, screens: [{ left, top, width, height, primary }],
//             windows: [{ screen, x, y, w, h, compact, role, pages: [{ url, title }] }] }
// x, y, w, h go from 0 to 1. The first window is the one to have before your eyes.
const WLM_SHAPES = (() => {
  // An ordinary Chrome window does not get narrower than this on Windows.
  const MIN_ORDINARY_PX = 516;
  const MAX_SCREENS = 4; // more are not tried: the combinations explode

  // tall: turned on its side. wide: 21:9. very-wide: 32:9, two screens in one.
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
    if (formOf({ width, height }) === 'wide') return long < 3000 ? 1 : 2;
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

  // How well a template suits these displays, and which display stands for each of
  // its screens. null when it needs a screen that is not there, or when a window
  // with several pages would come out too narrow.
  // Returns { score, same, displays }. same: made for exactly this kind of desk.
  function fit(template, displays) {
    const wanted = template.screens;
    if (wanted.length > displays.length || displays.length === 0) return null;
    let best = null;
    for (const chosen of permutations(displays.slice(0, MAX_SCREENS), wanted.length)) {
      if (!chosen.every((display, i) => formOf(boundsOf(display)) === formOf(wanted[i]))) continue;
      if (template.windows.some(win => !win.compact && win.pages.length > 1 && win.w * areaOf(chosen[win.screen]).width < MIN_ORDINARY_PX)) continue;
      let score = 0;
      let same = wanted.length === displays.length;
      chosen.forEach((display, i) => {
        const distance = Math.abs(sizeOf(boundsOf(display)) - sizeOf(wanted[i]));
        score += 4 - distance * 2;
        if (distance > 0) same = false;
        if (Boolean(display.isPrimary) === Boolean(wanted[i].primary)) score += 0.5;
        if (i > 0 && sameSide(wanted[0], wanted[i], boundsOf(chosen[0]), boundsOf(display))) score += 0.5;
      });
      score = score / wanted.length - 3 * (displays.length - wanted.length);
      if (!best || score > best.score) best = { score, same, displays: chosen };
    }
    return best;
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

  // Which of the windows open now goes into which place. The first in the list gets
  // the first place, and so on. If the windows are not enough, the tabs used last
  // leave the first window, which keeps at least the one in view. Narrow places are
  // for compact windows, so ordinary ones skip them.
  // windows: [{ id, tabs: [{ id, active, pinned, lastAccessed }] }], the one in use first.
  // Returns [{ place, windowId }] or [{ place, tabId }].
  function assign(places, windows) {
    const free = places.map((place, i) => ({ ...place, i })).filter(place => place.width >= MIN_ORDINARY_PX);
    const found = windows.slice(0, free.length).map((win, n) => ({ place: free[n].i, windowId: win.id }));
    if (!windows.length) return found;
    const spare = windows[0].tabs.filter(tab => !tab.active && !tab.pinned).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    for (const place of free.slice(found.length)) {
      const tab = spare.shift();
      if (!tab) break;
      found.push({ place: place.i, tabId: tab.id });
    }
    return found;
  }

  return { MIN_ORDINARY_PX, formOf, sizeOf, fit, place, asDrawn, assign };
})();

if (typeof module !== 'undefined') module.exports = WLM_SHAPES;
