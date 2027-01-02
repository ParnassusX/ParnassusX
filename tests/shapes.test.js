const test = require('node:test');
const assert = require('node:assert/strict');
const SHAPES = require('../lib/shapes.js');
const SITES = require('../lib/sites.js');

const display = (id, left, top, width, height, isPrimary = false, taskbar = 40) => ({
  id, isPrimary, bounds: { left, top, width, height }, workArea: { left, top, width, height: height - taskbar },
});
const LAPTOP = display('laptop', 0, 0, 1536, 864, true);
const FULL_HD = display('fhd', 0, 0, 1920, 1080, true);
const LARGE = display('large', 0, 0, 2560, 1440, true);
const WIDE = display('wide', 0, 0, 3440, 1440, true);
const VERY_WIDE = display('very', 0, 0, 5120, 1440, true);
const TALL = display('tall', 0, 0, 1080, 1920, true);

const page = n => ({ url: `https://site${n}.test/`, title: `Site ${n}` });
const screen = ({ bounds }, primary = false) => ({ ...bounds, primary });
const win = (screenIndex, x, y, w, h, pages = 1, extra = {}) => ({ screen: screenIndex, x, y, w, h, compact: false, role: 'r', pages: Array.from({ length: pages }, (_, i) => page(i)), ...extra });
const template = (screens, windows, id = 'a') => ({ id, name: 'A', what: 'w', job: 'j', screens, windows });
const halves = s => template([screen(s, true)], [win(0, 0, 0, 0.5, 1), win(0, 0.5, 0, 0.5, 1)]);

test('a screen is told by its form and by its size, not by its pixels alone', () => {
  assert.deepEqual([LAPTOP, FULL_HD, LARGE, WIDE, VERY_WIDE, TALL].map(d => SHAPES.formOf(d.bounds)),
    ['standard', 'standard', 'standard', 'wide', 'very-wide', 'tall']);
  assert.deepEqual([LAPTOP, FULL_HD, LARGE].map(d => SHAPES.sizeOf(d.bounds)), [0, 1, 2]);
  assert.ok(SHAPES.sizeOf({ width: 2560, height: 1080 }) < SHAPES.sizeOf(WIDE.bounds), 'the two common 21:9 sizes differ');
});

test('a template suits the kind of screen it was drawn for best', () => {
  for (const own of [LAPTOP, FULL_HD, LARGE, WIDE, VERY_WIDE, TALL]) {
    const found = SHAPES.fit(halves(own), [own]);
    assert.ok(found && found.same, `${own.id} is recognised`);
    for (const other of [LAPTOP, FULL_HD, LARGE, WIDE, VERY_WIDE, TALL].filter(d => d !== own)) {
      const elsewhere = SHAPES.fit(halves(own), [other]);
      const monitors = [FULL_HD, LARGE].includes(own) && [FULL_HD, LARGE].includes(other); // one size more or less
      assert.ok(!elsewhere || (elsewhere.score < found.score && elsewhere.same === monitors), `${own.id} is not better on ${other.id}`);
    }
  }
});

test('a template for two screens is not offered to one', () => {
  const two = template([screen(LAPTOP, true), screen(display('b', 1536, 0, 1920, 1080))], [win(0, 0, 0, 1, 1), win(1, 0, 0, 1, 1)]);
  assert.equal(SHAPES.fit(two, [LAPTOP]), null);
  assert.equal(SHAPES.fit(two, []), null);
});

test('each screen of the template finds the right display, wherever they stand', () => {
  const drawn = template([screen(LAPTOP, true), screen(display('b', 1536, 0, 1920, 1080))], [win(0, 0, 0, 1, 1), win(1, 0, 0, 1, 1)]);
  for (const [label, external] of [['right', display('x', 1536, 0, 1920, 1080)], ['left', display('x', -1920, 0, 1920, 1080)], ['above', display('x', 0, -1080, 1920, 1080)]]) {
    for (const displays of [[LAPTOP, external], [external, LAPTOP]]) {
      const { displays: chosen, same } = SHAPES.fit(drawn, displays);
      assert.deepEqual(chosen.map(d => d.id), ['laptop', 'x'], `monitor on the ${label}`);
      assert.equal(same, true);
      const { windows } = SHAPES.place(drawn, chosen);
      assert.equal(windows[1].left, external.workArea.left);
      assert.equal(windows[1].top, external.workArea.top);
      assert.equal(windows[1].height, external.workArea.height, 'the taskbar stays free');
    }
  }
});

test('one screen turned on its side takes the windows made for it', () => {
  const drawn = template([screen(LARGE, true), screen(display('t', 2560, 0, 1440, 2560))], [win(0, 0, 0, 1, 1), win(1, 0, 0, 1, 0.5), win(1, 0, 0.5, 1, 0.5)]);
  const main = display('main', 1440, 0, 2560, 1440, true);
  const tall = display('side', 0, 0, 1440, 2560);
  const { displays } = SHAPES.fit(drawn, [tall, main]);
  assert.deepEqual(displays.map(d => d.id), ['main', 'side']);
  assert.equal(SHAPES.fit(drawn, [main, display('flat', 4000, 0, 1920, 1080)]), null, 'no tall screen, no template');
});

test('a template for fewer screens comes after one for all of them', () => {
  const external = display('x', 1536, 0, 1920, 1080);
  const one = SHAPES.fit(halves(LAPTOP), [LAPTOP, external]);
  const two = SHAPES.fit(template([screen(LAPTOP, true), screen(external)], [win(0, 0, 0, 1, 1), win(1, 0, 0, 1, 1)]), [LAPTOP, external]);
  assert.ok(one, 'it still can be used');
  assert.equal(one.same, false);
  assert.ok(two.score > one.score);
});

test('windows never overlap by rounding and fill the screen to its edges', () => {
  const thirds = template([screen(WIDE, true)], [win(0, 0, 0, 1 / 3, 1), win(0, 1 / 3, 0, 1 / 3, 1), win(0, 2 / 3, 0, 1 / 3, 1)]);
  const [a, b, c] = SHAPES.place(thirds, [WIDE]).windows;
  assert.equal(a.left + a.width, b.left);
  assert.equal(b.left + b.width, c.left);
  assert.equal(c.left + c.width, WIDE.workArea.width);
});

test('a window too narrow for an ordinary one becomes compact, or the template is not offered', () => {
  const quarters = pages => template([screen(LARGE, true)], [0, 1, 2, 3].map(i => win(0, i / 4, 0, 0.25, 1, pages)));
  assert.ok(SHAPES.place(quarters(1), [FULL_HD]).windows.every(w => w.compact === true));
  assert.ok(SHAPES.place(quarters(1), [LARGE]).windows.every(w => w.compact === undefined));
  assert.equal(SHAPES.fit(quarters(3), [FULL_HD]), null, 'three pages cannot live in a window without tabs');
  assert.ok(SHAPES.fit(quarters(3), [LARGE]));
});

test('Opera does not make windows as narrow as Chrome does, so a small screen is divided into fewer parts', () => {
  const file = require.resolve('../lib/shapes.js');
  delete require.cache[file];
  globalThis.I18N = { browser: () => 'Opera' };
  const opera = require(file);
  delete globalThis.I18N;
  delete require.cache[file];
  const names = (shapes, width) => shapes.divisions({ id: '1', isPrimary: true, bounds: { left: 0, top: 0, width, height: 1040 }, workArea: { left: 0, top: 0, width, height: 1000 } }).map(({ id }) => id).join();
  assert.equal(names(SHAPES, 1536), 'halves,large-and-narrow,thirds,one-and-two,quarters');
  assert.equal(names(opera, 1536), 'halves,one-and-two,quarters');
  assert.equal(names(opera, 1920), names(SHAPES, 1920));
});

test('as drawn, a template keeps its own screens', () => {
  const { windows, displays } = SHAPES.asDrawn(halves(WIDE));
  assert.equal(displays.length, 1);
  assert.deepEqual(displays[0].bounds, WIDE.bounds);
  assert.equal(windows[1].left, 1720);
  assert.equal(windows[1].displayId, displays[0].id);
  assert.equal(windows[0].focused, true);
});

const open = (id, tabs) => ({ id, tabs });
const tab = (id, lastAccessed, extra = {}) => ({ id, lastAccessed, active: false, pinned: false, ...extra });
const place = (width) => ({ left: 0, top: 0, width, height: 700 });

test('the window in use gets the first place, the others follow', () => {
  const found = SHAPES.assign([place(900), place(600), place(600)], [open(7, [tab(1, 9)]), open(8, [tab(2, 5)]), open(9, [tab(3, 1)]), open(10, [tab(4, 0)])]);
  assert.deepEqual(found, [{ place: 0, windowId: 7 }, { place: 1, windowId: 8 }, { place: 2, windowId: 9 }], 'a fourth window is left alone');
});

test('when windows are missing the tabs used last leave the first one, never the one in view', () => {
  const tabs = [tab(1, 100, { active: true }), tab(2, 10), tab(3, 30), tab(4, 40, { pinned: true }), tab(5, 20)];
  const found = SHAPES.assign([place(900), place(600), place(600), place(600), place(600)], [open(7, tabs)]);
  assert.deepEqual(found, [{ place: 0, windowId: 7 }, { place: 1, tabId: 3 }, { place: 2, tabId: 5 }, { place: 3, tabId: 2 }], 'the pinned one stays, the last place stays empty');
});

test('places too narrow for an ordinary window are skipped', () => {
  const found = SHAPES.assign([place(300), place(900)], [open(7, [tab(1, 1, { active: true })])]);
  assert.deepEqual(found, [{ place: 1, windowId: 7 }]);
  assert.deepEqual(SHAPES.assign([place(300)], [open(7, [tab(1, 1)])]), []);
  assert.deepEqual(SHAPES.assign([place(900)], []), []);
});

// ---- By what the pages are for ----
const wants = (width, ...urls) => ({ width, height: 700, tabs: urls.map(url => ({ url })) });
const showing = (id, ...urls) => ({ id, tabs: urls.map((url, i) => ({ id: id * 10 + i, url, active: i === 0, pinned: false, lastAccessed: 100 - i })) });
const MAIL = 'https://mail.google.com/';
const OUTLOOK = 'https://outlook.live.com/mail/0/';
const CALENDAR = 'https://calendar.google.com/';
const CODE = 'https://github.com/pulls';
const CHAT = 'https://web.whatsapp.com/';
const OTHER = 'http://localhost:3000/';

test('mail goes where the template has mail, whatever the site and the order', () => {
  const places = [wants(900, CODE), wants(600, MAIL), wants(600, CALENDAR)];
  const windows = [showing(1, OUTLOOK), showing(2, CALENDAR), showing(3, 'https://gitlab.com/x')];
  for (const order of [windows, [...windows].reverse(), [windows[1], windows[2], windows[0]]]) {
    assert.deepEqual(SHAPES.assign(places, order, SITES), [{ place: 0, windowId: 3 }, { place: 1, windowId: 1 }, { place: 2, windowId: 2 }]);
  }
});

test('a page behind counts less than the one in view, a close kind less again, the rest by order', () => {
  const places = [wants(900, CODE), wants(600, CHAT), wants(600, MAIL)];
  assert.deepEqual(SHAPES.assign(places, [showing(1, OTHER), showing(2, OTHER, CHAT), showing(3, CALENDAR)], SITES),
    [{ place: 0, windowId: 1 }, { place: 1, windowId: 2 }, { place: 2, windowId: 3 }]);
});

test('one window with everything in it opens out, each page where it belongs', () => {
  const places = [wants(900, CODE), wants(600, CHAT), wants(600, MAIL)];
  assert.deepEqual(SHAPES.assign(places, [showing(1, CODE, OTHER, MAIL, CHAT)], SITES),
    [{ place: 0, windowId: 1 }, { place: 1, tabId: 13 }, { place: 2, tabId: 12 }]);
});

test('the window in use always has a place, and no window has two', () => {
  const places = [wants(900, MAIL), wants(600, CHAT)];
  const found = SHAPES.assign(places, [showing(1, OTHER), showing(2, MAIL), showing(3, CHAT)], SITES);
  assert.ok(found.some(({ windowId }) => windowId === 1), JSON.stringify(found));
  assert.equal(new Set(found.map(({ place: at }) => at)).size, found.length);
  assert.equal(new Set(found.map(({ windowId, tabId }) => windowId || `t${tabId}`)).size, found.length);
});
