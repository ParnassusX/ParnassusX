const test = require('node:test');
const assert = require('node:assert/strict');
const WLM_ARRANGE = require('../lib/arrange.js');

const saved = (urls, at = [0, 0, 800, 600]) => ({ left: at[0], top: at[1], width: at[2], height: at[3], tabs: urls.map(url => ({ url })) });
let nextTab = 100;
const open = (id, urls, at = [0, 0, 800, 600]) => ({ id, left: at[0], top: at[1], width: at[2], height: at[3], tabs: urls.map(url => ({ id: nextTab++, url })) });
const M = 'https://mail.test/', C = 'https://cal.test/', D = 'https://docs.test/a', E = 'https://docs.test/b', X = 'https://x.test/';

test('a window that already shows the pages is reused, nothing is opened', () => {
  const mail = open(1, [M, C]);
  const docs = open(2, [D, E]);
  const { steps, extras } = WLM_ARRANGE.plan([saved([D, E]), saved([M, C])], [mail, docs]);
  assert.deepEqual(steps.map(s => s.windowId), [2, 1]);
  assert.ok(steps.every(s => s.tabs.every(tab => tab.tabId !== null && tab.move === false)));
  assert.deepEqual(extras, []);
});

test('only missing pages are opened, in the window they belong to', () => {
  const { steps } = WLM_ARRANGE.plan([saved([D, E, X])], [open(1, [D, E])]);
  assert.equal(steps[0].windowId, 1);
  assert.deepEqual(steps[0].tabs.map(tab => tab.tabId === null), [false, false, true]);
});

test('a page open in another window is brought over instead of opened twice', () => {
  // Everything ended up in one window; the layout wants three.
  const all = open(1, [M, D, E, C, X]);
  const { steps, extras } = WLM_ARRANGE.plan([saved([M]), saved([D, E]), saved([C])], [all]);
  const reused = steps.filter(s => s.windowId === 1);
  assert.equal(reused.length, 1, 'one saved window keeps the open one');
  assert.ok(steps.every(s => s.tabs.every(tab => tab.tabId !== null)), 'no page is opened again');
  const ids = steps.flatMap(s => s.tabs.map(tab => tab.tabId));
  assert.equal(new Set(ids).size, ids.length, 'no tab is used twice');
  assert.deepEqual(extras, []);
});

test('two tabs on the same page are counted, not merged', () => {
  const { steps } = WLM_ARRANGE.plan([saved([M, M])], [open(1, [M])]);
  assert.deepEqual(steps[0].tabs.map(tab => tab.tabId === null), [false, true]);
});

test('unrelated windows are left alone and reported as extras', () => {
  const { steps, extras } = WLM_ARRANGE.plan([saved([M])], [open(1, [X]), open(2, [M])]);
  assert.equal(steps[0].windowId, 2);
  assert.deepEqual(extras, [1]);
});

test('a window emptied by the plan is not an extra: it closes by itself', () => {
  // Window 2 holds one page that belongs to the first saved window.
  const { steps, extras } = WLM_ARRANGE.plan([saved([M, C, D, E])], [open(1, [M, C, D]), open(2, [E])]);
  assert.equal(steps[0].windowId, 1);
  assert.equal(steps[0].tabs[3].move, true);
  assert.deepEqual(extras, []);
});

test('one shared page among many does not make two windows the same', () => {
  const { steps } = WLM_ARRANGE.plan([saved([M, C, D, E])], [open(1, [M, X, X + '1', X + '2', X + '3', X + '4'])]);
  assert.equal(steps[0].windowId, null, 'a new window is made');
  assert.equal(steps[0].tabs[0].move, true, 'but the open mail tab is brought over, not duplicated');
});

test('identical windows go to the closest place', () => {
  const left = open(1, [M], [0, 0, 500, 500]);
  const right = open(2, [M], [2000, 0, 500, 500]);
  const { steps } = WLM_ARRANGE.plan([saved([M], [1990, 0, 500, 500]), saved([M], [10, 0, 500, 500])], [left, right]);
  assert.deepEqual(steps.map(s => s.windowId), [2, 1]);
});

test('similarity ignores nothing-to-compare and is 1 only for the same pages', () => {
  assert.equal(WLM_ARRANGE.similarity([], ['a']), 0);
  assert.equal(WLM_ARRANGE.similarity(['a', 'b'], ['b', 'a']), 1);
  assert.ok(WLM_ARRANGE.similarity(['a'], ['a', 'b', 'c']) > 0.6);
  assert.ok(WLM_ARRANGE.similarity(['a', 'b', 'c', 'd'], ['a', 'x', 'y', 'z']) < WLM_ARRANGE.MIN_SCORE);
});

test('a compact window is matched with a compact one, takes its page from an ordinary one, and gives none away', () => {
  const at = { left: 0, top: 0, width: 400, height: 400 };
  const saved = (url, compact) => ({ ...at, compact, tabs: [{ url }] });
  const open = (id, url, compact) => ({ ...at, id, compact, tabs: [{ id: id * 10, url }] });
  const chat = 'https://chat.test/';
  assert.deepEqual(WLM_ARRANGE.plan([saved(chat, true)], [open(1, chat, false), open(2, chat, true)]).steps[0], { windowId: 2, tabs: [{ tabId: 20, move: false }] });
  assert.deepEqual(WLM_ARRANGE.plan([saved(chat, true)], [open(1, chat, false)]).steps[0], { windowId: null, tabs: [{ tabId: 10, move: true }] }, 'the page leaves its window and is not reloaded');
  assert.deepEqual(WLM_ARRANGE.plan([saved(chat, false)], [open(2, chat, true)]).steps[0], { windowId: null, tabs: [{ tabId: null, move: false }] }, 'Chrome does not let a tab out of a compact window');
});

test('a window with everything in it does not become the window of a layout, unless it is its own', () => {
  const day = { left: 0, top: 0, width: 800, height: 600, tabs: ['https://mail.test/', 'https://cal.test/', 'https://todo.test/'].map(url => ({ url })) };
  const everything = { id: 1, left: 0, top: 0, width: 1900, height: 1000, tabs: [...day.tabs, ...Array.from({ length: 37 }, (_, i) => ({ url: `https://site${i}.test/` }))].map((tab, i) => ({ ...tab, id: 100 + i })) };
  const taken = WLM_ARRANGE.plan([day], [everything]);
  assert.equal(taken.steps[0].windowId, null, 'a new window');
  assert.deepEqual(taken.steps[0].tabs.map(({ tabId, move }) => [tabId, move]), [[100, true], [101, true], [102, true]], 'with its pages, not reloaded');
  assert.equal(WLM_ARRANGE.plan([day], [everything], { owns: () => true }).steps[0].windowId, 1);
});
