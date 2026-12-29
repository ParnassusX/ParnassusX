const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const WLM = require('../lib/layout.js');
const SHAPES = require('../lib/shapes.js');
const PREVIEW = require('../lib/preview.js');

const { jobs, templates } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library', 'templates.json'), 'utf8'));

const display = (id, left, top, width, height, isPrimary = false) => ({
  id, isPrimary, bounds: { left, top, width, height }, workArea: { left, top, width, height: height - 48 },
});
// What people have on their desk, as Chrome measures it.
const DESKS = {
  laptop: [display('a', 0, 0, 1536, 864, true)],
  'Full HD monitor': [display('a', 0, 0, 1920, 1080, true)],
  '27 inch monitor': [display('a', 0, 0, 2560, 1440, true)],
  ultrawide: [display('a', 0, 0, 3440, 1440, true)],
  'super ultrawide': [display('a', 0, 0, 5120, 1440, true)],
  'upright monitor': [display('a', 0, 0, 1080, 1920, true)],
  'laptop and monitor beside it': [display('a', 0, 0, 1536, 864, true), display('b', 1536, 0, 1920, 1080)],
  'laptop and monitor above it': [display('a', 0, 0, 1536, 864, true), display('b', -190, -1080, 1920, 1080)],
  'two monitors': [display('a', 0, 0, 1920, 1080, true), display('b', 1920, 0, 1920, 1080)],
  'large monitor and upright one': [display('a', 0, 0, 2560, 1440, true), display('b', 2560, -560, 1440, 2560)],
  'three monitors': [display('a', 0, 0, 1920, 1080, true), display('b', 1920, 0, 1920, 1080), display('c', -1920, 0, 1920, 1080)],
};

const overlap = (a, b) => a.screen === b.screen
  && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.001
  && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.001;

test('there are at least 25 ready-made layouts, each with its own name and text in both languages', () => {
  assert.ok(templates.length >= 25, `${templates.length}`);
  assert.equal(new Set(templates.map(({ id }) => id)).size, templates.length);
  for (const language of ['en', 'it']) {
    const names = templates.map(template => template[language].name);
    assert.equal(new Set(names).size, names.length, `two share a name in ${language}`);
    for (const template of templates) {
      assert.ok(template[language].name.length <= 34, `${template.id}: the name fits on one line`);
      assert.ok(template[language].what.length >= 20 && template[language].what.length <= 160, `${template.id} says what it is for, briefly`);
    }
    for (const [job, texts] of Object.entries(jobs)) assert.ok(texts[language], job);
  }
  assert.deepEqual([...new Set(templates.map(({ job }) => job))].sort(), Object.keys(jobs).sort(), 'every kind of work is used and named');
});

test('no two have the same windows on the same kind of screens', () => {
  const seen = new Map();
  for (const template of templates) {
    const screens = template.screens.map(screen => SHAPES.formOf(screen) + SHAPES.sizeOf(screen)).join('+');
    const windows = template.windows.map(({ screen, x, y, w, h }) => [screen, x, y, w, h].map(n => n.toFixed(2)).join(',')).sort().join(' ');
    const key = `${screens} ${windows}`;
    assert.equal(seen.get(key), undefined, `${template.id} is ${seen.get(key)} again`);
    seen.set(key, template.id);
  }
});

test('windows stay on their screen, and never cover each other', () => {
  for (const { id, screens, windows } of templates) {
    assert.ok(windows.length > 0, id);
    for (const win of windows) {
      assert.ok(screens[win.screen], `${id}: a window without its screen`);
      assert.ok(win.x >= 0 && win.y >= 0 && win.w > 0 && win.h > 0 && win.x + win.w <= 1.0001 && win.y + win.h <= 1.0001, `${id}: outside its screen`);
      const width = win.w * screens[win.screen].width;
      assert.ok(win.compact || width >= SHAPES.MIN_ORDINARY_PX, `${id}: ${Math.round(width)} pixels are too few for an ordinary window`);
      assert.ok(width >= 300, `${id}: ${Math.round(width)} pixels are too few for any page`);
    }
    windows.forEach((a, i) => windows.slice(i + 1).forEach(b => assert.ok(!overlap(a, b), `${id}: two windows cover each other`)));
    assert.ok(screens.every((_, i) => windows.some(win => win.screen === i)), `${id}: a screen is left empty`);
    assert.equal(screens.filter(({ primary }) => primary).length, 1, id);
  }
});

test('pages are on the web, and a window without tabs has just one', () => {
  for (const { id, windows } of templates) {
    for (const { pages, compact } of windows) {
      assert.ok(pages.length > 0, id);
      if (compact) assert.equal(pages.length, 1, `${id}: a compact window shows one page`);
      for (const { url, title } of pages) {
        assert.equal(new URL(url).protocol, 'https:', `${id}: ${url}`);
        assert.ok(title, `${id}: ${url} has no title`);
      }
    }
  }
});

test('each is recognised on the screens it was drawn for', () => {
  for (const template of templates) {
    const found = SHAPES.fit(template, SHAPES.asDrawn(template).displays);
    assert.ok(found, template.id);
    assert.equal(found.same, !template.tv, `${template.id}: one for a television is never said to be made for this screen`);
  }
});

test('everybody finds some made for their desk, and wherever they fit they stay on the screen', () => {
  for (const [desk, displays] of Object.entries(DESKS)) {
    const fits = templates.map(template => ({ template, fit: SHAPES.fit(template, displays) })).filter(({ fit }) => fit);
    assert.ok(fits.filter(({ fit }) => fit.same).length >= 2, `${desk}: only ${fits.filter(({ fit }) => fit.same).length}`);
    for (const { template, fit } of fits) {
      const layout = WLM.sanitizeLayout(SHAPES.place(template, fit.displays));
      assert.equal(layout.windows.length, template.windows.length, `${template.id} on ${desk} keeps its windows`);
      for (const win of layout.windows) {
        const area = displays.find(({ id }) => id === win.displayId).workArea;
        assert.ok(win.left >= area.left && win.top >= area.top && win.left + win.width <= area.left + area.width && win.top + win.height <= area.top + area.height, `${template.id} on ${desk}`);
        const plan = WLM.planPlacement(win, displays, layout.displays, { fit: true });
        assert.deepEqual([plan.left, plan.top, plan.width, plan.height], [win.left, win.top, win.width, win.height], `${template.id} on ${desk} opens where it was drawn`);
      }
    }
  }
});

test('kept for other screens, a ready-made layout is scaled onto these', () => {
  for (const template of templates) {
    const clean = WLM.sanitizeLayout(SHAPES.asDrawn(template));
    for (const [desk, displays] of Object.entries(DESKS)) {
      for (const win of clean.windows) {
        const plan = WLM.planPlacement(win, displays, clean.displays, { fit: true });
        const area = displays.find(({ id }) => id === plan.displayId).workArea;
        assert.ok(plan.left >= area.left && plan.top >= area.top && plan.left + plan.width <= area.left + area.width && plan.top + plan.height <= area.top + area.height, `${template.id} on ${desk}`);
      }
    }
  }
});

test('the drawing shows every window', () => {
  for (const template of templates) {
    const svg = PREVIEW.renderPreviewSvg(SHAPES.asDrawn(template));
    assert.equal((svg.match(/class="win /g) || []).length, template.windows.length, template.id);
  }
});
