// What the extension remembers about screens: for every set of screens it has
// seen, where each window was. Pure logic, no chrome.* calls;
// background/screens.js feeds it and moves the windows.
//
// No address is stored here. To recognise a window after Chrome restarts, the
// pages it shows are reduced to short hashes.
//
// memory: {
//   version: 1,
//   current: key of the setup connected now, or null,
//   since: when Chrome was started,
//   setups: { key: { name, origin, screens, firstSeen, lastSeen, at, then, layout, places: { token: place } } },
//   windows: { token: { type, pages, sections, sites, seen, closed, open, hidden, of } },
// }
// type: as Chrome calls it: normal, popup, or app for an installed web app.
// closed: when it was found closed. open: it was not minimized at the last calm look. hidden: the system minimized
// it when its screen went away, so it should come back with the screen.
// of: { layout name: index } the layouts it is a window of, see ownWindows().
// place: { left, top, width, height, state, at }. A token is the lasting identity
// of a window: Chrome gives windows new ids at every start.
const WLM_SCREENS = (() => {
  const i18n = typeof require === 'function' ? require('./i18n.js') : I18N;
  const t = i18n.t;
  const layoutLib = typeof require === 'function' ? require('./layout.js') : WLM;
  const arrange = typeof require === 'function' ? require('./arrange.js') : WLM_ARRANGE;
  const { hash, isBlank } = typeof require === 'function' ? require('./pages.js') : WLM_PAGES;

  // Scaled screens are rounded to whole pixels, and not always the same way.
  const TOLERANCE_PX = 8;
  const MAX_SETUPS = 20;
  const MAX_WINDOWS = 80;
  const MAX_PAGES = 150;
  const FORGET_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;
  const SIDES = ['left', 'top', 'width', 'height'];
  // What happens when a setup is connected.
  const ACTIONS = ['restore', 'layout', 'nothing'];

  function emptyMemory() {
    return { version: 1, current: null, setups: {}, windows: {} };
  }

  function readMemory(raw) {
    if (!raw || raw.version !== 1 || typeof raw.setups !== 'object' || typeof raw.windows !== 'object') return emptyMemory();
    return raw;
  }

  // ---- Sets of screens ----------------------------------------------------

  const near = (a, b) => SIDES.every(side => Math.abs(a[side] - b[side]) <= TOLERANCE_PX);

  // Names such as "Generic PnP Monitor" say nothing to the user.
  function usefulName(name) {
    const clean = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    return /generic|pnp|unknown|default|^display\b/i.test(clean) ? '' : clean;
  }

  // The shape of a setup, measured from the main screen. Ids are left out: the
  // system can hand out new ones when a monitor is plugged in again.
  function shapeOf(displays) {
    const primary = displays.find(d => d.isPrimary) || displays[0];
    return displays
      .map(d => ({
        left: d.bounds.left - primary.bounds.left,
        top: d.bounds.top - primary.bounds.top,
        width: d.bounds.width,
        height: d.bounds.height,
        primary: d === primary,
        internal: d.isInternal === true,
        name: usefulName(d.name),
      }))
      .sort((a, b) => a.left - b.left || a.top - b.top);
  }

  function sameShape(a, b) {
    return a.length === b.length && a.every((screen, i) => screen.primary === b[i].primary && near(screen, b[i]));
  }

  // The desk and the meeting room can have a screen of the same size on the same side. The
  // names tell them apart, when the system gives them: often it does not.
  const namesOf = shape => shape.map(({ name }) => name).filter(Boolean).sort();
  function otherNames(a, b) {
    const [mine, theirs] = [namesOf(a), namesOf(b)];
    return mine.length > 0 && mine.length === theirs.length && mine.join() !== theirs.join();
  }

  // The key of the setup these displays form: one already known, or a new key.
  function setupKey(memory, displays) {
    const shape = shapeOf(displays);
    const alike = Object.keys(memory.setups).filter(key => sameShape(memory.setups[key].screens, shape) && !otherNames(memory.setups[key].screens, shape));
    const known = alike.find(key => namesOf(memory.setups[key].screens).join() === namesOf(shape).join()) || alike[0];
    if (known) return known;
    const key = shape.map(s => `${s.left},${s.top},${s.width}x${s.height}${s.primary ? '*' : ''}`).join('|');
    return memory.setups[key] ? `${key} ${namesOf(shape).join('|')}` : key;
  }

  function touchSetup(memory, key, displays, now) {
    const existing = memory.setups[key];
    const { left, top } = (displays.find(d => d.isPrimary) || displays[0]).bounds;
    memory.setups[key] = existing
      ? { ...existing, ...(namesOf(existing.screens).length ? {} : { screens: shapeOf(displays) }), origin: { left, top }, lastSeen: now }
      : { name: null, origin: { left, top }, screens: shapeOf(displays), firstSeen: now, lastSeen: now, at: null, then: 'restore', layout: null, places: {} };
    return memory.setups[key];
  }

  function setupTitle(setup) {
    if (setup.name) return setup.name;
    const laptop = setup.screens.some(s => s.internal);
    const others = setup.screens.filter(s => !s.internal);
    if (laptop && others.length === 0) return t('Laptop screen only');
    const named = others.length <= 2 && others.every(s => s.name) ? others.map(s => s.name).join(' + ') : i18n.count(others.length, 'screen');
    return laptop ? t('Laptop + {screens}', { screens: named }) : named;
  }

  function setupDetail(setup) {
    return setup.screens.map(s => `${s.width} × ${s.height}`).join(' + ');
  }

  // Windows that were open the last time this setup was looked at, measured from
  // the main screen like the screens themselves, so both can be drawn together.
  function placesNow(setup) {
    return Object.values(setup.places)
      .filter(place => place.at === setup.at)
      .map(({ left, top, width, height, state }) => ({ left: left - setup.origin.left, top: top - setup.origin.top, width, height, state }));
  }

  // ---- Recognising windows ------------------------------------------------

  // A window as reported by Chrome, reduced to what the memory needs. Private
  // windows keep their position only: not even a hash of their pages is taken.
  function sketch(win) {
    const urls = win.incognito ? [] : (win.tabs || []).map(tab => tab.url || tab.pendingUrl || '').filter(url => !isBlank(url)).slice(0, MAX_PAGES);
    const site = url => { try { return new URL(url).origin; } catch (e) { return url; } };
    const section = url => { try { return site(url) + '/' + new URL(url).pathname.split('/')[1]; } catch (e) { return url; } };
    return {
      id: win.id, left: win.left, top: win.top, width: win.width, height: win.height, state: win.state,
      incognito: win.incognito === true,
      type: win.type || 'normal',
      pages: urls.map(url => hash(layoutLib.urlKey(url))),
      sections: urls.map(url => hash(section(url))),
      sites: urls.map(url => hash(site(url))),
    };
  }

  // Same pages, or failing that the same part of a site (office.com/mail is not
  // office.com/calendar), or the same site: pages change while people work. An
  // installed web app and a browser window on the same page are two things.
  function likeness(a, b) {
    if (b.type && a.type !== b.type) return 0;
    return Math.max(arrange.similarity(a.pages, b.pages), 0.85 * arrange.similarity(a.sections, b.sections || []), 0.7 * arrange.similarity(a.sites, b.sites));
  }

  // Where every window was at the last look, on whatever screens, the minimized ones too:
  // Windows 11 minimizes those of a monitor that goes away, so they have no place on the laptop.
  function lastBoxes(memory) {
    const last = Math.max(0, ...Object.values(memory.windows).map(known => known.seen));
    return Object.fromEntries(Object.entries(memory.windows).filter(([, { seen, box }]) => box && seen === last).map(([token, { box }]) => [token, box]));
  }
  // Chrome gives the size a minimized window will have, and may open one of them at a start.
  const sameBox = (win, box) => (win.state === 'maximized' || box.state === 'maximized' ? inPlace(win, box) : near(win, box));

  // Gives every open window its token and refreshes what is known about it.
  // ids maps the window ids of this browser session to tokens; it starts empty
  // after a restart, and then windows are recognised by what they show.
  // loosely: Chrome has just opened its windows again, so another page of the same site is
  // good enough. In calm moments a new window is new, whatever site it is on: only one with
  // the same pages is taken for a window that was closed.
  // lastPlaces: token -> where the windows were when Chrome was last seen, from lastBoxes().
  const AGAIN = 0.8;
  const samePages = (win, known) => arrange.similarity(win.pages, known.pages) >= AGAIN;
  function bind(memory, ids, windows, makeToken, now, loosely = true, lastPlaces = {}) {
    const next = {};
    const bound = new Set();
    for (const win of windows) {
      const token = ids[win.id];
      const known = token && memory.windows[token];
      // After a crash "Restore" puts the first window into the empty one that is already
      // open. Once an empty window shows pages, it is looked at again.
      if (!known || (win.pages.length && !known.pages.length)) continue;
      next[win.id] = token;
      bound.add(token);
    }
    const strangers = windows.filter(win => !next[win.id]);
    const remembered = Object.keys(memory.windows).filter(token => !bound.has(token));
    const pairs = arrange.pair(strangers, remembered,
      (win, token) => (loosely || win.type === 'app' || samePages(win, memory.windows[token]) ? likeness(win, memory.windows[token]) : 0),
      (win, token) => now - memory.windows[token].seen);
    const found = strangers.map((win, i) => (pairs.has(i) ? remembered[pairs.get(i)] : null));
    // While Chrome was starting its site has sent it somewhere else, to log in again say.
    // Chrome reopens a window exactly where it was, so the place tells which one it is, if
    // no other fits. An empty window tells nothing: Chrome also opens those there.
    const lost = remembered.filter(token => lastPlaces[token] && !found.includes(token));
    const fits = win => (win.pages.length ? lost.filter(token => win.type === (memory.windows[token].type || 'normal') && sameBox(win, lastPlaces[token])) : []);
    const claims = strangers.map((win, i) => (found[i] ? [] : fits(win)));
    strangers.forEach((win, i) => {
      const [token, ...others] = claims[i];
      const alone = token && !others.length && claims.filter(claim => claim.includes(token)).length === 1;
      next[win.id] = found[i] || (alone ? token : memory.windows[ids[win.id]] ? ids[win.id] : makeToken());
    });

    // A window that shows nothing now, because it is closing or still loading, is
    // known by what it showed before: forget that, and it is a stranger next time.
    for (const win of windows) {
      const token = next[win.id];
      const { pages, sections, sites } = win;
      const box = { left: win.left, top: win.top, width: win.width, height: win.height, state: win.state };
      memory.windows[token] = { pages, sections, sites, ...memory.windows[token], type: win.type, seen: now, box, ...(pages.length ? { pages, sections, sites } : {}) };
      delete memory.windows[token].closed;
    }
    return next;
  }

  // ids: of the open windows. Those of the look before that are not there any more.
  function noteClosed(memory, idsBefore, ids, now) {
    const open = new Set(Object.values(ids));
    for (const token of Object.values(idsBefore)) if (!open.has(token) && memory.windows[token]) memory.windows[token].closed = now;
  }

  // Chrome has just started, and memory.since still says when it did the time before: how many
  // of the windows that were open when it was last seen are here again, and which are not. Only ordinary windows with pages count: Chrome never
  // reopens the others. lastPlaces: as for bind().
  function cameBack(memory, lastPlaces, ids) {
    const open = new Set(Object.values(ids));
    const counts = token => memory.windows[token] && (memory.windows[token].type || 'normal') === 'normal' && memory.windows[token].pages.length > 0;
    const last = Object.keys(lastPlaces).filter(counts);
    const here = last.filter(token => open.has(token)).length;
    const row = last.length === 1 || here === 1 ? closedInARow(memory).filter(token => counts(token) && !open.has(token) && !last.includes(token)) : [];
    return { here, gone: [...last.filter(token => !open.has(token)), ...row] };
  }

  // Many close their windows one at a time, and Chrome with the last one: then it reopens
  // only that. These are the others, each closed within a minute of the next. Who had
  // several windows when Chrome ended, and finds them again, had closed the others on purpose.
  const IN_A_ROW_MS = 60 * 1000;
  function closedInARow(memory) {
    const known = Object.entries(memory.windows);
    const before = known.filter(([, { closed }]) => closed > (memory.since || 0)).sort(([, a], [, b]) => b.closed - a.closed);
    let next = Math.max(0, ...known.map(([, { seen, closed = 0 }]) => Math.max(seen, closed)));
    const row = [];
    for (const [token, { closed }] of before) {
      if (next - closed > IN_A_ROW_MS) break;
      row.push(token);
      next = closed;
    }
    return row;
  }

  // closed: what Chrome lists as closed, [{ id, at, tabs: [{ url }] }]. Which of those are
  // the windows with these tokens: Map(token -> id).
  function findClosed(memory, tokens, closed) {
    const windows = closed.map(({ id, tabs }) => ({ ...sketch({ id, tabs }), type: undefined }));
    const pairs = arrange.pair(tokens, windows, (token, win) => likeness(memory.windows[token], win), (token, win) => -closed[windows.indexOf(win)].at);
    return new Map([...pairs].map(([i, j]) => [tokens[i], closed[j].id]));
  }

  // Who minimized a window? Windows 11 does it to every window of a screen that
  // goes away. The user does it in calm moments, which noteOpen has seen.
  function noteOpen(memory, windows, ids) {
    for (const win of windows) {
      const known = memory.windows[ids[win.id]];
      known.open = win.state !== 'minimized';
      if (known.open) delete known.hidden;
    }
  }

  // Called right after a change of screens, before anyone could touch anything.
  function noteHidden(memory, windows, ids) {
    for (const win of windows) {
      const known = memory.windows[ids[win.id]];
      if (win.state !== 'minimized') delete known.hidden;
      else if (known.open) known.hidden = true;
    }
  }

  // ---- Windows of a layout ------------------------------------------------

  // A window that a layout has opened, or that was open when it was saved, stays
  // that window of the layout while people work in it, also after a restart.
  // Otherwise the layout would open a new one beside it every time.
  // Returns Map(window id -> index in the layout).
  function ownWindows(memory, ids, layoutName) {
    const own = new Map();
    for (const [id, token] of Object.entries(ids)) {
      const { of = {} } = memory.windows[token] || {};
      if (Object.prototype.hasOwnProperty.call(of, layoutName)) own.set(Number(id), of[layoutName]);
    }
    return own;
  }

  // filled: [[index in the layout, window id]]. Whatever was noted before for this
  // layout is replaced.
  function claimWindows(memory, ids, layoutName, filled) {
    renameLayout(memory, layoutName, null);
    for (const [index, id] of filled) {
      const known = memory.windows[ids[id]];
      if (known) known.of = { ...known.of, [layoutName]: index };
    }
  }

  // The same as a note to keep: { token: index in the layout }.
  function ownersOf(memory, layoutName) {
    return Object.fromEntries(Object.entries(memory.windows).filter(([, { of }]) => of && Object.prototype.hasOwnProperty.call(of, layoutName)).map(([token, { of }]) => [token, of[layoutName]]));
  }
  function setOwners(memory, layoutName, owners) {
    renameLayout(memory, layoutName, null);
    for (const [token, index] of Object.entries(owners)) if (memory.windows[token]) memory.windows[token].of = { ...memory.windows[token].of, [layoutName]: index };
  }

  // A window has been taken out of the layout: those after it have another number now.
  function removeWindowOf(memory, layoutName, index) {
    for (const known of Object.values(memory.windows)) {
      const { of } = known;
      if (!of || !Object.prototype.hasOwnProperty.call(of, layoutName) || of[layoutName] < index) continue;
      if (of[layoutName] > index) known.of = { ...of, [layoutName]: of[layoutName] - 1 };
      else { const { [layoutName]: gone, ...others } = of; known.of = others; }
      if (Object.keys(known.of).length === 0) delete known.of;
    }
  }

  // to: null when the layout is no longer there.
  function renameLayout(memory, from, to) {
    for (const known of Object.values(memory.windows)) {
      if (!known.of || !Object.prototype.hasOwnProperty.call(known.of, from)) continue;
      const { [from]: index, ...others } = known.of;
      known.of = to === null ? others : { ...others, [to]: index };
      if (Object.keys(known.of).length === 0) delete known.of;
    }
  }

  // ---- Places -------------------------------------------------------------

  // Minimized, or filling the screen for a video or a presentation: a passing
  // state, not a place. Its place is kept, and it is not moved unless it was the
  // system that minimized it.
  const isResting = win => win.state === 'minimized' || win.state === 'fullscreen';

  // Windows whose turn comes after the others: those that were resting when the
  // screens changed, once they are in use again, and installed web apps. Chrome
  // does not reopen those when it starts: people do, when they need them.
  // returned: tokens of windows that were last seen before this start of Chrome. It did
  // not close properly, and the user has pressed Restore.
  function latecomers(windows, ids, idsBefore, held, returned = new Set()) {
    return windows.filter(win => !isResting(win) && (held[ids[win.id]] === 'waiting' || (idsBefore[win.id] !== ids[win.id] && (win.type === 'app' || returned.has(ids[win.id])))));
  }

  // What was noted about windows that are no longer open says nothing about others.
  function forgetClosed(held, ids) {
    const open = new Set(Object.values(ids));
    for (const token of Object.keys(held)) if (!open.has(token)) delete held[token];
  }

  // The ids of the last look, if these are the same windows: then Chrome has been running
  // all the time and only the extension has started again, as in an update. At least one
  // has to show what it showed: after a crash Chrome may give an id again.
  function sameWindows(memory, windows) {
    const known = memory.ids || {};
    const ids = {};
    for (const win of windows) if (known[win.id] && memory.windows[known[win.id]]) ids[win.id] = known[win.id];
    return windows.some(win => ids[win.id] && likeness(win, memory.windows[ids[win.id]]) >= arrange.MIN_SCORE) ? ids : null;
  }

  // Stores where every window is now, for the setup that is connected. Windows
  // in `held` keep the place they had: they are waiting to be moved, or refused
  // to, so where they are now is not where they belong.
  function recordPlaces(memory, key, windows, ids, now, held = {}) {
    const setup = memory.setups[key];
    if (!setup) return;
    for (const win of windows) {
      const token = ids[win.id];
      const previous = setup.places[token];
      // Scaled screens round every move by a pixel. Keeping the first numbers
      // stops that from adding up, one connection after the other.
      if (held[token] || isResting(win) || (previous && inPlace(win, previous))) {
        if (previous) previous.at = now;
        continue;
      }
      setup.places[token] = { left: win.left, top: win.top, width: win.width, height: win.height, state: win.state, at: now };
    }
    setup.at = now;
  }

  function contains(area, win) {
    const x = win.left + win.width / 2;
    const y = win.top + win.height / 2;
    return x >= area.left && x < area.left + area.width && y >= area.top && y < area.top + area.height;
  }

  // A maximized window is in place when it is maximized on the right screen,
  // whatever the exact pixels: a taskbar may have moved in the meantime.
  function inPlace(win, place) {
    if (win.state !== place.state) return false;
    if (win.state === 'normal') return near(win, place);
    return contains(place, win) && contains(win, place);
  }

  function visibleShare(win, displays) {
    let visible = 0;
    for (const { bounds: b } of displays) {
      const w = Math.min(win.left + win.width, b.left + b.width) - Math.max(win.left, b.left);
      const h = Math.min(win.top + win.height, b.top + b.height) - Math.max(win.top, b.top);
      if (w > 0 && h > 0) visible += w * h;
    }
    return visible / (win.width * win.height);
  }

  // The moves that bring the windows back to where they were on this setup.
  // A window this setup has never seen stays where it is, unless it is out of
  // sight: then it is brought onto the main screen.
  // Returns { back: [move], rescue: [move], waiting: [token] },
  // move = { id, token, to: { left, top, width, height, state } }.
  function planPutBack(memory, key, windows, ids, displays) {
    const places = memory.setups[key] ? memory.setups[key].places : {};
    const plan = { back: [], rescue: [], waiting: [] };
    for (const win of windows) {
      const token = ids[win.id];
      const place = places[token];
      const hidden = win.state === 'minimized' && (memory.windows[token] || {}).hidden === true;
      if (isResting(win) && !hidden) {
        if (place) plan.waiting.push(token);
      } else if (place) {
        const { left, top, width, height, state } = place;
        if (!inPlace(win, place)) plan.back.push({ id: win.id, token, to: { left, top, width, height, state } });
      } else if (!hidden && visibleShare(win, displays) < 0.3) {
        const { left, top, width, height } = layoutLib.planPlacement({ left: win.left, top: win.top, width: win.width, height: win.height }, displays);
        plan.rescue.push({ id: win.id, token, to: { left, top, width, height, state: 'normal' } });
      }
    }
    return plan;
  }

  // Keeps the memory small. Setups the user has named or given a layout stay.
  function prune(memory, now) {
    const tokens = Object.keys(memory.windows).sort((a, b) => memory.windows[b].seen - memory.windows[a].seen);
    tokens.forEach((token, i) => {
      if (i >= MAX_WINDOWS || now - memory.windows[token].seen > FORGET_WINDOW_MS) delete memory.windows[token];
    });
    const expendable = Object.keys(memory.setups)
      .filter(key => key !== memory.current && !memory.setups[key].name && !memory.setups[key].layout)
      .sort((a, b) => memory.setups[b].lastSeen - memory.setups[a].lastSeen);
    const excess = Object.keys(memory.setups).length - MAX_SETUPS;
    if (excess > 0) for (const key of expendable.slice(-excess)) delete memory.setups[key];
    for (const setup of Object.values(memory.setups)) {
      for (const token of Object.keys(setup.places)) if (!memory.windows[token]) delete setup.places[token];
    }
  }

  return {
    ACTIONS, TOLERANCE_PX, MAX_SETUPS, MAX_WINDOWS,
    emptyMemory, readMemory, shapeOf, setupKey, touchSetup, setupTitle, setupDetail, placesNow,
    hash, sketch, bind, noteClosed, cameBack, findClosed, samePages, forgetClosed, sameWindows, noteOpen, noteHidden, isResting, latecomers, recordPlaces, inPlace, planPutBack, prune,
    ownWindows, ownersOf, setOwners, claimWindows, renameLayout, removeWindowOf, lastBoxes,
  };
})();

if (typeof module !== 'undefined') module.exports = WLM_SCREENS;
