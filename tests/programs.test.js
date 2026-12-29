const test = require('node:test');
const assert = require('node:assert/strict');
const PROGRAMS = require('../lib/programs.js');
const WLM = require('../lib/layout.js');

const display = (id, left, top, width, height, isPrimary = false) => ({
  id, isPrimary, bounds: { left, top, width, height }, workArea: { left, top, width, height: height - 40 },
});
const monitor = (name, left, top, width, height, scale, primary = false) => ({ name, left, top, width, height, scale, primary });

test('each monitor finds its display, whatever the zoom and wherever it stands', () => {
  // A laptop at 125% with a Full HD monitor above it: in real pixels the numbers differ.
  const displays = [display('laptop', 0, 0, 1536, 864, true), display('above', -190, -1080, 1920, 1080)];
  const monitors = [monitor('D2', -100, -1080, 1920, 1080, 1), monitor('D1', 0, 0, 1920, 1080, 1.25, true)];
  assert.deepEqual([...PROGRAMS.pairScreens(displays, monitors)], [['laptop', 'D1'], ['above', 'D2']]);
});

test('two equal monitors are told apart by their side', () => {
  const displays = [display('left', -1920, 0, 1920, 1080), display('main', 0, 0, 1920, 1080, true), display('right', 1920, 0, 1920, 1080)];
  const monitors = [monitor('R', 1920, 0, 1920, 1080, 1), monitor('L', -1920, 0, 1920, 1080, 1), monitor('M', 0, 0, 1920, 1080, 1, true)];
  const pairs = PROGRAMS.pairScreens(displays, monitors);
  assert.deepEqual(['left', 'main', 'right'].map(id => pairs.get(id)), ['L', 'M', 'R']);
});

test('screens one of the two does not know are left out', () => {
  assert.equal(PROGRAMS.pairScreens([], [monitor('A', 0, 0, 10, 10, 1, true)]).size, 0);
  assert.equal(PROGRAMS.pairScreens([display('a', 0, 0, 1920, 1080, true), display('b', 1920, 0, 1920, 1080)], [monitor('A', 0, 0, 1920, 1080, 1, true)]).size, 1);
});

test('a place goes to the helper and back without moving', () => {
  const displays = [display('a', 0, 0, 1536, 864, true), display('b', 1536, -200, 2560, 1440)];
  const monitorOf = new Map([['a', 'D1'], ['b', 'D2']]);
  const plan = { left: 1536 + 640, top: -200 + 350, width: 1280, height: 700, state: 'normal', displayId: 'b' };
  const there = PROGRAMS.toHelper(plan, displays, monitorOf);
  assert.deepEqual(there, { monitor: 'D2', state: 'normal', x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  assert.deepEqual(PROGRAMS.toChrome(there, displays, monitorOf), plan);
  assert.equal(PROGRAMS.toChrome({ monitor: 'gone', x: 0, y: 0, w: 1, h: 1 }, displays, monitorOf), null);
});

const win = (name, title, left, top, width, height, state = 'normal', displayId = 'a') => ({ name, title, left, top, width, height, state, displayId });

test('the windows of this browser are not other programs', () => {
  const chrome = win('Google Chrome', 'Inbox - Google Chrome', 7, 0, 946, 817);
  const slack = win('Slack', 'General', 960, 0, 576, 824);
  const own = [{ left: 0, top: 0, width: 960, height: 824, state: 'normal', title: 'Inbox', displayId: 'a' }];
  assert.deepEqual(PROGRAMS.others([chrome, slack], own), [slack]);
});

test('the window of another profile stays, even when it lies exactly under one of ours', () => {
  const mine = win('Google Chrome', 'Inbox - Google Chrome', 0, 0, 1536, 824, 'maximized');
  const other = win('Work - Chrome', 'Calendar - Google Chrome', 0, 0, 1536, 824, 'maximized');
  const own = [{ left: -8, top: -8, width: 1552, height: 840, state: 'maximized', title: 'Inbox', displayId: 'a' }];
  assert.deepEqual(PROGRAMS.others([other, mine], own), [other]);
  assert.deepEqual(PROGRAMS.others([other, mine], [{ ...own[0], title: 'changed meanwhile' }]).length, 1, 'one of ours takes away one, not both');
});

test('a program that only sits where one of our windows is does not disappear', () => {
  const excel = win('Excel', 'budget', 0, 0, 1536, 824, 'maximized');
  assert.deepEqual(PROGRAMS.others([excel], [{ left: 0, top: 0, width: 1536, height: 824, state: 'maximized', title: 'Inbox', displayId: 'a' }]), [excel]);
});

const ID = '0123456789abcdef';
const whatsapp = { id: ID, name: 'WhatsApp', left: 0, top: 0, width: 600, height: 800, state: 'normal', displayId: 'a' };

test('what a file says about programs is cleaned: no path, no command', () => {
  const [clean] = PROGRAMS.sanitize([{ ...whatsapp, start: 'C:\\evil.exe', with: '/run' }]);
  assert.deepEqual(clean, whatsapp);
  assert.deepEqual(PROGRAMS.sanitize([{ ...whatsapp, id: 'C:\\evil.exe' }, { ...whatsapp, id: '../x' }, { ...whatsapp, width: -1 }, { ...whatsapp, left: 1e9 }, null, 'x', { id: ID }]), []);
  assert.equal(PROGRAMS.sanitize(Array.from({ length: 200 }, () => whatsapp)).length, 30);
  assert.deepEqual(PROGRAMS.sanitize('x'), []);
});

const layoutWith = programs => ({ windows: [{ left: 0, top: 0, width: 800, height: 600, tabs: [{ url: 'https://a.test/' }] }], displays: [display('a', 0, 0, 1920, 1080, true)], programs });

test('a layout keeps its programs when it is saved, copied, changed and taken back', () => {
  const presets = {};
  WLM.addPreset(presets, 'Work', layoutWith([whatsapp]), 1);
  assert.deepEqual(presets.Work.programs, [whatsapp]);
  assert.deepEqual(WLM.normalizeStoredEntry(presets.Work).programs, [whatsapp]);
  assert.deepEqual(presets[WLM.duplicatePreset(presets, 'Work', 2).name].programs, [whatsapp]);

  WLM.updatePreset(presets, 'Work', layoutWith([]), 3);
  assert.equal(presets.Work.programs, undefined, 'updated without programs');
  WLM.revertPreset(presets, 'Work', 4);
  assert.deepEqual(presets.Work.programs, [whatsapp], 'the earlier version had one');
  assert.equal(WLM.normalizeStoredEntry(presets.Work).history[0].programs, undefined);
});

test('choosing other programs is a change that can be taken back', () => {
  const presets = {};
  WLM.addPreset(presets, 'Work', layoutWith(undefined), 1);
  assert.equal(presets.Work.programs, undefined);
  assert.equal(WLM.setPrograms(presets, 'Work', [whatsapp], 2).ok, true);
  assert.deepEqual(presets.Work.programs, [whatsapp]);
  WLM.setPrograms(presets, 'Work', [], 3);
  assert.equal(presets.Work.programs, undefined);
  WLM.revertPreset(presets, 'Work', 4);
  assert.deepEqual(presets.Work.programs, [whatsapp]);
  assert.equal(WLM.setPrograms(presets, 'Gone', [whatsapp], 5).ok, false);
});

test('removing a tab or making a window compact leaves the programs alone', () => {
  const presets = {};
  const layout = layoutWith([whatsapp]);
  layout.windows[0].tabs.push({ url: 'https://b.test/' });
  WLM.addPreset(presets, 'Work', layout, 1);
  WLM.removeTab(presets, 'Work', 0, 1, 2);
  WLM.setCompact(presets, 'Work', 0, true, 3);
  assert.deepEqual(presets.Work.programs, [whatsapp]);
  assert.deepEqual(presets.Work.history[0].programs, [whatsapp]);
});
