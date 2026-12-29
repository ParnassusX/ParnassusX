// The windows of other programs in a layout: WhatsApp, a folder, another browser.
// Pure logic, no chrome.* calls. They are listed, moved and started by a small
// Windows program, helper/windows, which measures in real pixels and speaks of parts
// of a monitor. Chrome measures after the zoom of the system. Here one is turned
// into the other, so that in a layout programs are kept like browser windows.
//
// In a layout: programs: [{ id, name, left, top, width, height, state, displayId }]
// id is the name the helper knows the program by. How to start it stays with the
// helper, on this computer: a layout never carries it.
const WLM_PROGRAMS = (() => {
  const MAX_PROGRAMS = 30;
  const ID = /^[0-9a-f]{16}$/;

  // Which monitor of the helper each of Chrome's displays is: Map(display id ->
  // monitor name). Without the zoom their sizes are the same, both know which one is
  // the main one, and the others are on the same side of it.
  function pairScreens(displays, monitors) {
    const centre = (box, scale = 1) => ({ x: (box.left + box.width / 2) / scale, y: (box.top + box.height / 2) / scale });
    const mainDisplay = displays.find(d => d.isPrimary) || displays[0];
    const mainMonitor = monitors.find(m => m.primary) || monitors[0];
    const turn = (a, b) => Math.atan2(a.y - b.y, a.x - b.x);
    const difference = (display, monitor) => {
      const { bounds } = display;
      let sum = Math.abs(bounds.width - monitor.width / monitor.scale) + Math.abs(bounds.height - monitor.height / monitor.scale);
      if ((display === mainDisplay) !== (monitor === mainMonitor)) return sum + 1e6;
      if (display === mainDisplay) return sum;
      const apart = turn(centre(bounds), centre(mainDisplay.bounds)) - turn(centre(monitor), centre(mainMonitor));
      return sum + 1000 * Math.abs(Math.atan2(Math.sin(apart), Math.cos(apart)));
    };
    let best = { cost: Infinity, pairs: [] };
    const tryOut = (left, free, pairs, cost) => {
      if (cost >= best.cost) return;
      if (left.length === 0 || free.length === 0) { best = { cost, pairs }; return; }
      for (const monitor of free) tryOut(left.slice(1), free.filter(m => m !== monitor), [...pairs, [left[0].id, monitor.name]], cost + difference(left[0], monitor));
    };
    if (displays.length && monitors.length) tryOut(displays.slice(0, 6), monitors.slice(0, 6), [], 0);
    return new Map(best.pairs);
  }

  const areaOf = display => display.workArea || display.bounds;

  // Where a window of the helper is, in Chrome's measures. null: on no known screen.
  function toChrome(place, displays, monitorOf) {
    const display = displays.find(d => monitorOf.get(d.id) === place.monitor);
    if (!display) return null;
    const area = areaOf(display);
    const [left, right] = [place.x, place.x + place.w].map(part => Math.round(area.left + part * area.width));
    const [top, bottom] = [place.y, place.y + place.h].map(part => Math.round(area.top + part * area.height));
    return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top), state: place.state === 'maximized' ? 'maximized' : 'normal', displayId: display.id };
  }

  // The other way round. plan: what WLM.planPlacement() gives.
  function toHelper(plan, displays, monitorOf) {
    const area = areaOf(displays.find(d => d.id === plan.displayId));
    return {
      monitor: monitorOf.get(plan.displayId) || '', state: plan.state,
      x: (plan.left - area.left) / area.width, y: (plan.top - area.top) / area.height, w: plan.width / area.width, h: plan.height / area.height,
    };
  }

  // Windows keeps an invisible border around Chrome's windows and Chrome counts it.
  const NEAR = 18;
  const near = (a, b) => ['left', 'top'].every(k => Math.abs(a[k] - b[k]) <= NEAR) && ['width', 'height'].every(k => Math.abs(a[k] - b[k]) <= 2 * NEAR);
  const BROWSER = /chrome|chromium|edge|brave|vivaldi|opera/i;

  // The helper sees the windows of this browser too, but those the extension moves by
  // itself. own: [{ left, top, width, height, state, title }], title of the tab in
  // view. Another profile's window can lie exactly under one of ours: the title tells.
  function others(windows, own) {
    const left = [...windows];
    for (const mine of own) {
      const here = left.filter(win => win.state === mine.state && (mine.state !== 'normal' ? win.displayId === mine.displayId : near(win, mine)));
      const found = here.find(win => mine.title && win.title.startsWith(mine.title.slice(0, 60))) || here.find(win => BROWSER.test(win.name));
      if (found) left.splice(left.indexOf(found), 1);
    }
    return left;
  }

  // From a file or from the disk, so nothing is taken for granted.
  function sanitize(programs) {
    if (!Array.isArray(programs)) return [];
    const number = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100000;
    return programs
      .filter(p => p && typeof p === 'object' && ID.test(p.id) && typeof p.name === 'string' && [p.left, p.top, p.width, p.height].every(number) && p.width > 0 && p.height > 0)
      .slice(0, MAX_PROGRAMS)
      .map(({ id, name, left, top, width, height, state, displayId }) => ({
        id, name: name.slice(0, 80), left, top, width, height, state: state === 'maximized' ? 'maximized' : 'normal',
        ...(typeof displayId === 'string' || typeof displayId === 'number' ? { displayId: String(displayId).slice(0, 100) } : {}),
      }));
  }

  return { pairScreens, toChrome, toHelper, others, sanitize };
})();

if (typeof module !== 'undefined') module.exports = WLM_PROGRAMS;
