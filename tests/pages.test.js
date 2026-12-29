const test = require('node:test');
const assert = require('node:assert/strict');
const PAGES = require('../lib/pages.js');
const ARRANGE = require('../lib/arrange.js');
const SCREENS = require('../lib/screens.js');
const WLM = require('../lib/layout.js');

const { SAME, INSIDE, SAME_SITE, OTHER } = PAGES;
const NONE = new Map();
const close = (saved, open, leads = NONE) => PAGES.closeness(PAGES.read(saved), PAGES.read(open), leads);
let id = 1000;
const win = (urls, more = {}) => ({ left: 0, top: 0, width: 800, height: 600, tabs: [urls].flat().map(url => ({ url })), ...more });
const now = (windowId, urls, more = {}) => ({ id: windowId, ...win(urls, more), tabs: [urls].flat().map(url => ({ id: id++, url })) });

test('the same page is the same whatever the fragment, and a page further inside counts too', () => {
  assert.equal(close('https://a.test/x/#top', 'https://a.test/x'), SAME);
  assert.equal(close('https://claude.ai/code', 'https://claude.ai/code/session_1'), INSIDE);
  assert.equal(close('https://a.test/', 'https://a.test/any/page?q=1'), INSIDE);
  assert.equal(close('https://chart.test/chart/?symbol=A', 'https://chart.test/chart/x1y2/?symbol=A'), INSIDE);
  assert.equal(close('https://chart.test/chart/?symbol=A', 'https://chart.test/chart/x1y2/?symbol=B'), SAME_SITE);
  assert.equal(close('https://a.test/code', 'https://a.test/codes'), SAME_SITE, 'whole words, not letters');
  assert.equal(close('https://docs.test/d/A', 'https://docs.test/d/B'), SAME_SITE, 'two documents are two pages');
  assert.equal(close('https://a.test/', 'http://a.test/'), OTHER);
});

test('a document is the same one on any of its sheets, slides or boards', () => {
  const sheet = 'https://docs.google.com/spreadsheets/d/1AbC-d_9/edit';
  assert.equal(close(`${sheet}?gid=0#gid=0`, `${sheet}?gid=1743#gid=1743`), SAME);
  assert.equal(close(sheet, 'https://docs.google.com/spreadsheets/u/1/d/1AbC-d_9/edit'), SAME);
  assert.equal(close(sheet, 'https://docs.google.com/spreadsheets/d/another/edit'), SAME_SITE);
  assert.equal(close('https://www.figma.com/design/Kx1/Home?node-id=0-1', 'https://www.figma.com/design/Kx1/Home?node-id=12-40&t=x'), SAME);
  assert.equal(close('https://drive.google.com/file/d/F1/view', 'https://drive.google.com/file/d/F2/view'), SAME_SITE);
});

test('a page where the work begins stands for what it goes on to, not the other way round', () => {
  assert.equal(close('https://claude.ai/new', 'https://claude.ai/chat/1a2b'), INSIDE);
  assert.equal(close('https://claude.ai/chat/1a2b', 'https://claude.ai/new'), SAME_SITE);
  assert.equal(close('https://docs.google.com/document/u/0/', 'https://docs.google.com/document/d/1AbC/edit'), INSIDE);
  assert.equal(close('https://docs.google.com/document/u/0/', 'https://docs.google.com/spreadsheets/d/1AbC/edit'), SAME_SITE);
  assert.equal(close('https://docs.google.com/document/u/0/', 'https://docs.google.com/document/u/1/d/1AbC/edit'), SAME_SITE, 'another account');
  assert.equal(close('https://drive.google.com/drive/my-drive', 'https://drive.google.com/drive/folders/x'), INSIDE);
  assert.equal(PAGES.isInside('https://claude.ai/new', 'https://claude.ai/chat/1a2b'), false, 'only a person goes on from there');
  assert.equal(PAGES.isInside('https://claude.ai/code', 'https://claude.ai/code/session_1'), true);
});

test('a page to log in is told from the others', () => {
  for (const url of ['https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=1', 'https://accounts.google.com/v3/signin/identifier?x=1', 'https://github.com/login?return_to=x', 'https://create.kahoot.it/auth/login', 'https://sso.acme.it/']) assert.ok(PAGES.isSignIn(url), url);
  for (const url of ['https://docs.test/d/A', 'https://news.test/authors', 'https://a.test/blog/login-tips', 'https://mail.google.com/mail/u/0/']) assert.ok(!PAGES.isSignIn(url), url);
});

test('after a morning of work nothing opens twice', () => {
  const layout = [win(['https://claude.ai/new', 'https://docs.google.com/spreadsheets/d/S1/edit?gid=0#gid=0']), win('https://mail.google.com/')];
  const open = [now(1, ['https://claude.ai/chat/77', 'https://docs.google.com/spreadsheets/d/S1/edit?gid=1743#gid=1743']), now(2, 'https://mail.google.com/mail/u/0/#inbox/42')];
  const { steps, extras } = ARRANGE.plan(layout, open);
  assert.deepEqual(steps.map(step => step.windowId), [1, 2]);
  assert.ok(steps.every(step => step.tabs.every(tab => tab.tabId !== null)));
  assert.deepEqual(extras, []);
});

test('mail, calendar and chat are one of each, but two accounts are two', () => {
  assert.equal(close('https://mail.google.com/', 'https://mail.google.com/mail/u/0/#inbox'), SAME);
  assert.equal(close('https://app.slack.com/client/T1/C1', 'https://app.slack.com/client/T1/C2'), SAME);
  assert.equal(close('https://web.whatsapp.com/', 'https://web.whatsapp.com/send?phone=1'), SAME);
  assert.equal(close('https://mail.google.com/mail/u/0/', 'https://mail.google.com/mail/u/1/'), OTHER);
  assert.equal(close('https://app.slack.com/client/T1/C1', 'https://app.slack.com/client/T2/C1'), OTHER);
});

test('a page that reloads itself with something in the query is still that page', () => {
  assert.ok(PAGES.isStill('https://map.test/map.ashx', 'https://map.test/map.ashx?t=1798500'));
  assert.ok(PAGES.isStill('https://a.test/x/', 'https://a.test/x#part'));
  assert.equal(PAGES.isStill('https://video.test/watch?v=1', 'https://video.test/watch?v=2'), false);
  assert.equal(PAGES.isStill('https://a.test/', 'https://a.test/other'), false);
});

test('where an address has led is remembered as hashes, replaced, and never grows without end', () => {
  let stored = PAGES.learn(undefined, 'https://todo.test/app', 'https://app.todo.test/app/today');
  assert.doesNotMatch(JSON.stringify(stored), /todo/, 'no address is stored');
  let leads = PAGES.leadsFrom(stored);
  assert.equal(close('https://todo.test/app', 'https://app.todo.test/app/today', leads), SAME);
  assert.equal(close('https://todo.test/app', 'https://app.todo.test/app/inbox', leads), SAME_SITE);
  assert.equal(close('https://todo.test/app', 'https://app.other.test/', leads), OTHER);
  // A login page loads itself again with another address. It counts only for what has led there.
  const [mail, login] = ['https://mail.test/inbox', 'https://login.idp.test/oauth2/authorize?nonce='];
  const signedOut = PAGES.leadsFrom(PAGES.learn([], mail, `${login}1`));
  assert.deepEqual([`${login}1`, `${login}2`].map(url => close(mail, url, signedOut)), [SAME, INSIDE]);
  assert.equal(close('https://todo.test/app', `${login}2`, signedOut), OTHER);
  stored = PAGES.learn(stored, 'https://todo.test/app', 'https://todo.test/app');
  assert.deepEqual(stored, [], 'it leads nowhere else any more');
  for (let i = 0; i < 400; i++) stored = PAGES.learn(stored, `https://a.test/${i}`, `https://b.test/${i}`);
  assert.equal(stored.length, PAGES.MAX_LEADS);
  leads = PAGES.leadsFrom(stored);
  assert.equal(close('https://a.test/399', 'https://b.test/399', leads), SAME);
  assert.equal(close('https://a.test/0', 'https://b.test/0', leads), OTHER, 'the oldest is forgotten');
  assert.deepEqual([...PAGES.leadsFrom('broken')], []);
});

test('a site that has gone on to another address is not opened again', () => {
  const layout = [win('https://mail.google.com/'), win('https://claude.ai/code'), win('https://docs.test/d/A')];
  const open = [now(1, 'https://claude.ai/code/session_9'), now(2, 'https://mail.google.com/mail/u/0/'), now(3, 'https://docs.test/d/B')];
  const { steps, extras } = ARRANGE.plan(layout, open);
  assert.deepEqual(steps.map(step => step.windowId), [2, 1, null], 'the other document is not the one that was saved');
  assert.deepEqual(extras, [3]);
});

test('a page further inside never leaves its window for a layout, the same page does', () => {
  const mine = now(1, ['https://news.test/', 'https://git.test/org/pull/5', 'https://mail.google.com/mail/u/0/', 'https://a.test/1', 'https://a.test/2', 'https://a.test/3']);
  const { steps } = ARRANGE.plan([win('https://git.test/org'), win('https://mail.google.com/')], [mine]);
  const [git, mail] = steps;
  assert.ok(git.windowId === null || git.windowId === 1);
  if (git.windowId === null) assert.equal(git.tabs[0].tabId, null, 'opened, not taken away');
  assert.ok(mail.tabs[0].tabId === mine.tabs[2].id, 'there is one mail');
});

test('between two windows the exact page wins over one further inside', () => {
  const inside = now(1, 'https://a.test/x/deep');
  const exact = now(2, 'https://a.test/x', { left: 3000 });
  assert.equal(ARRANGE.plan([win('https://a.test/x')], [inside, exact]).steps[0].windowId, 2);
});

test('a window of the layout stays its window: by itself nothing opens, by hand the saved page comes back in it', () => {
  const layout = [win('https://docs.test/d/A')];
  const open = [now(7, 'https://docs.test/d/B')];
  const owns = (saved, opened) => saved === layout[0] && opened.id === 7;
  assert.deepEqual(ARRANGE.plan(layout, open, { owns, gentle: true }).steps[0], { windowId: 7, tabs: [{ tabId: open[0].tabs[0].id, move: false }] });
  assert.deepEqual(ARRANGE.plan(layout, open, { owns }).steps[0], { windowId: 7, tabs: [{ tabId: null, move: false }] });
  assert.equal(ARRANGE.plan(layout, open, { gentle: true }).steps[0].windowId, null, 'a window of somebody else is left alone');
  const elsewhere = [now(7, 'https://video.test/')];
  assert.equal(ARRANGE.plan(layout, elsewhere, { owns, gentle: true }).steps[0].windowId, null, 'used for something else now');
});

test('the memory knows the windows of a layout after a restart, a new save and a new name', () => {
  const memory = SCREENS.emptyMemory();
  let n = 0;
  const token = () => `t${n++}`;
  const sketch = (windowId, url) => SCREENS.sketch({ id: windowId, left: 0, top: 0, width: 800, height: 600, state: 'normal', type: 'normal', tabs: [{ url }] });
  let ids = SCREENS.bind(memory, {}, [sketch(1, 'https://chat.test/client/a'), sketch(2, 'https://docs.test/d/A')], token, 1);
  SCREENS.claimWindows(memory, ids, 'Day', [[0, 1], [1, 2]]);
  assert.deepEqual([...SCREENS.ownWindows(memory, ids, 'Day')], [[1, 0], [2, 1]]);
  ids = SCREENS.bind(memory, {}, [sketch(11, 'https://chat.test/client/b'), sketch(12, 'https://docs.test/d/A')], token, 2);
  assert.deepEqual([...SCREENS.ownWindows(memory, ids, 'Day')], [[11, 0], [12, 1]], 'other ids, another channel');
  SCREENS.claimWindows(memory, ids, 'Day', [[0, 12]]);
  assert.deepEqual([...SCREENS.ownWindows(memory, ids, 'Day')], [[12, 0]], 'only the windows of the last save');
  SCREENS.renameLayout(memory, 'Day', 'Morning');
  assert.deepEqual([[...SCREENS.ownWindows(memory, ids, 'Day')], [...SCREENS.ownWindows(memory, ids, 'Morning')]], [[], [[12, 0]]]);
  assert.deepEqual([...SCREENS.ownWindows(memory, ids, 'constructor')], []);
});

test('the popup does not call a site that has gone on a change of the layout', () => {
  const layoutOf = (...urls) => ({ windows: urls.map(url => win(url)), displays: [] });
  const presets = { Day: layoutOf('https://mail.google.com/', 'https://claude.ai/code', 'https://docs.test/d/A') };
  const same = WLM.matchPreset(layoutOf('https://mail.google.com/mail/u/0/', 'https://claude.ai/code/session_1', 'https://docs.test/d/A'), presets);
  assert.deepEqual([same.name, same.score, same.added, same.removed], ['Day', 1, 0, 0]);
  const other = WLM.matchPreset(layoutOf('https://mail.google.com/mail/u/0/', 'https://claude.ai/code', 'https://docs.test/d/B'), presets);
  assert.deepEqual([other.added, other.removed], [1, 1]);
});

test('comparing hundreds of layouts and tabs stays quick', () => {
  const presets = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`L${i}`, { windows: [win(Array.from({ length: 48 }, (__, j) => `https://s${j % 9}.test/p${i}/${j}`))], displays: [] }]));
  const current = { windows: [win(Array.from({ length: 100 }, (_, j) => `https://s${j % 9}.test/now/${j}`))], displays: [] };
  const start = process.hrtime.bigint();
  WLM.matchPreset(current, presets);
  ARRANGE.plan(Object.values(presets).slice(0, 20).flatMap(p => p.windows), Array.from({ length: 60 }, (_, i) => now(i + 1, Array.from({ length: 25 }, (__, j) => `https://s${j % 9}.test/now/${i}/${j}`))));
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(ms < 3000, `${ms.toFixed(0)} ms`);
});

test('mail and calendar of the same address are two pages', () => {
  const [MAIL, CALENDAR] = ['https://outlook.office.com/mail/', 'https://outlook.office.com/calendar/view/week'];
  assert.equal(close(MAIL, CALENDAR), SAME_SITE);
  assert.equal(close(MAIL, 'https://outlook.office.com/mail/inbox/id/AAQ'), SAME, 'one message is the mail');
  assert.equal(close('https://outlook.office.com/', MAIL), SAME, 'saved without saying which');
});

test('what comes after the # counts when it is the page, not when it is a place in it', () => {
  assert.equal(close('https://kibana.test/app#/view/errors', 'https://kibana.test/app#/view/sales'), SAME_SITE);
  assert.equal(close('https://kibana.test/app#/view/errors', 'https://kibana.test/app#/view/errors'), SAME);
  assert.equal(close('https://kibana.test/app', 'https://kibana.test/app#/view/errors'), INSIDE);
  assert.equal(close('https://docs.test/guide', 'https://docs.test/guide#install'), SAME);
});
