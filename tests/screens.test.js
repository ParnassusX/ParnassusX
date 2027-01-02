const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/screens.js');
const I18N = require('../lib/i18n.js');

const display = (left, top, width, height, extra = {}) => ({ id: String(left), isPrimary: false, bounds: { left, top, width, height }, workArea: { left, top, width, height }, ...extra });
const LAPTOP = display(0, 0, 1920, 1080, { isPrimary: true, isInternal: true });
const DESK = display(1920, 0, 2560, 1440);
const win = (id, urls, at, state = 'normal', extra = {}) => S.sketch({ id, left: at[0], top: at[1], width: at[2], height: at[3], state, tabs: urls.map(url => ({ url })), ...extra });
let n = 0;
const makeToken = () => `t${++n}`;

// A memory that has seen the windows on the given screens.
function remember(displays, windows, memory = S.emptyMemory(), ids = {}, now = 1000) {
  const key = S.setupKey(memory, displays);
  S.touchSetup(memory, key, displays, now);
  memory.current = key;
  const bound = S.bind(memory, ids, windows, makeToken, now);
  S.recordPlaces(memory, key, windows, bound, now);
  return { memory, key, ids: bound };
}

test('a setup is recognised by its shape, not by display ids', () => {
  const memory = S.emptyMemory();
  const key = S.setupKey(memory, [LAPTOP, DESK]);
  S.touchSetup(memory, key, [LAPTOP, DESK], 1);
  assert.equal(S.setupKey(memory, [{ ...DESK, id: 'new-id' }, { ...LAPTOP, id: 'other' }]), key);
  assert.equal(S.setupKey(memory, [LAPTOP, display(1921, 0, 2559, 1441)]), key, 'rounding does not make a new setup');
  assert.notEqual(S.setupKey(memory, [LAPTOP]), key);
  assert.notEqual(S.setupKey(memory, [LAPTOP, display(-2560, 0, 2560, 1440)]), key, 'the other side is another setup');
});

test('windows go back to where they were when the screens return', () => {
  const docked = [win(1, ['https://a.test/'], [2000, 100, 1200, 900]), win(2, ['https://b.test/'], [100, 80, 1000, 700])];
  const { memory, key, ids } = remember([LAPTOP, DESK], docked);
  // Unplugged: the system squeezes window 1 onto the laptop.
  const undocked = [win(1, ['https://a.test/'], [300, 50, 1200, 900]), win(2, ['https://b.test/'], [100, 80, 1000, 700])];
  remember([LAPTOP], undocked, memory, ids, 2000);
  // Plugged in again, with the windows still squeezed.
  const plan = S.planPutBack(memory, key, undocked, ids, [LAPTOP, DESK]);
  assert.equal(plan.back.length, 1, 'only the window that moved');
  assert.deepEqual(plan.back[0].to, { left: 2000, top: 100, width: 1200, height: 900, state: 'normal' });
  assert.equal(plan.back[0].id, 1);
});

test('after a restart windows are recognised by what they show', () => {
  const before = [win(1, ['https://a.test/x', 'https://a.test/y'], [2000, 100, 1200, 900]), win(2, ['https://b.test/'], [100, 80, 1000, 700])];
  const { memory, key } = remember([LAPTOP, DESK], before);
  // New session: new ids, one page changed inside the first window.
  const after = [win(71, ['https://b.test/'], [10, 10, 900, 700]), win(72, ['https://a.test/x', 'https://a.test/z'], [20, 20, 900, 700])];
  const ids = S.bind(memory, {}, after, makeToken, 5000);
  const plan = S.planPutBack(memory, key, after, ids, [LAPTOP, DESK]);
  assert.deepEqual(plan.back.map(m => [m.id, m.to.left]).sort(), [[71, 100], [72, 2000]]);
});

test('a window that only shares the site is still recognised, an unrelated one is not', () => {
  const { memory } = remember([LAPTOP], [win(1, ['https://tracker.test/board'], [0, 0, 800, 600])]);
  const token = Object.keys(memory.windows)[0];
  assert.equal(S.bind(memory, {}, [win(9, ['https://tracker.test/ticket/12'], [0, 0, 800, 600])], makeToken, 2000)[9], token);
  const other = S.bind(memory, {}, [win(10, ['https://news.test/'], [0, 0, 800, 600])], makeToken, 3000)[10];
  assert.notEqual(other, token);
});

test('a window seen while it is closing, with nothing in it, is still recognised afterwards', () => {
  const { memory, ids } = remember([LAPTOP], [win(1, ['https://a.test/docs'], [0, 0, 800, 600]), win(2, ['https://a.test/report'], [900, 0, 800, 600])]);
  S.bind(memory, ids, [win(1, [], [0, 0, 800, 600]), win(2, ['https://a.test/report'], [900, 0, 800, 600])], makeToken, 2000);
  const again = S.bind(memory, {}, [win(9, ['https://a.test/docs'], [0, 0, 800, 600])], makeToken, 3000);
  assert.equal(again[9], ids[1], 'not taken for the other window of the same site');
});

test('no address is stored, and private windows leave no trace of their pages', () => {
  const secret = 'https://bank.test/account/42';
  const windows = [win(1, [secret], [0, 0, 800, 600]), win(2, ['https://hidden.test/'], [900, 0, 800, 600], 'normal', { incognito: true })];
  const { memory, ids } = remember([LAPTOP], windows);
  const text = JSON.stringify(memory);
  assert.equal(/bank|account|hidden|https?:/.test(text), false, text);
  assert.deepEqual(memory.windows[ids[2]].pages, []);
  assert.ok(memory.setups[memory.current].places[ids[2]], 'but its position is remembered');
});

test('minimized windows keep the place they had', () => {
  const { memory, key, ids } = remember([LAPTOP, DESK], [win(1, ['https://a.test/'], [2000, 100, 1200, 900])]);
  const minimized = [win(1, ['https://a.test/'], [300, 50, 1200, 900], 'minimized')];
  S.recordPlaces(memory, key, minimized, ids, 2000);
  assert.equal(memory.setups[key].places[ids[1]].left, 2000);
  assert.equal(S.placesNow(memory.setups[key]).length, 1);
  const plan = S.planPutBack(memory, key, minimized, ids, [LAPTOP, DESK]);
  assert.deepEqual(plan.back, [], 'it is not woken up');
  assert.deepEqual(plan.waiting, [ids[1]], 'it is put back when the user opens it');
});

test('a window the system minimized comes back with its screen, also after a restart', () => {
  const { memory, key, ids } = remember([LAPTOP, DESK], [win(1, ['https://a.test/'], [2000, 100, 1200, 900]), win(2, ['https://b.test/'], [2100, 200, 900, 700], 'maximized')]);
  S.noteOpen(memory, [win(1, ['https://a.test/'], [2000, 100, 1200, 900]), win(2, ['https://b.test/'], [2100, 200, 900, 700], 'maximized')], ids);
  // The monitor goes away and Windows 11 minimizes what was on it.
  const away = [win(1, ['https://a.test/'], [30, 30, 1200, 900], 'minimized'), win(2, ['https://b.test/'], [40, 40, 900, 700], 'minimized')];
  S.noteHidden(memory, away, ids);
  const onLaptop = S.planPutBack(memory, S.setupKey(memory, [LAPTOP]), away, ids, [LAPTOP]);
  assert.deepEqual([onLaptop.back, onLaptop.rescue], [[], []], 'with no place on the laptop it stays minimized, as Windows wants');
  remember([LAPTOP], away, memory, ids, 2000);
  S.noteOpen(memory, away, ids); // calm looks while away do not make it the user's doing
  // Chrome restarts: new ids.
  const later = [win(71, ['https://a.test/'], [30, 30, 1200, 900], 'minimized'), win(72, ['https://b.test/'], [40, 40, 900, 700], 'minimized')];
  const again = S.bind(memory, {}, later, makeToken, 3000);
  S.noteHidden(memory, later, again);
  const plan = S.planPutBack(memory, key, later, again, [LAPTOP, DESK]);
  assert.deepEqual(plan.back.map(m => [m.id, m.to.left, m.to.state]).sort(), [[71, 2000, 'normal'], [72, 2100, 'maximized']]);
  assert.deepEqual(plan.waiting, []);
});

test('a window the user minimized stays minimized, whoever hid it before', () => {
  const at = [2000, 100, 1200, 900];
  const { memory, key, ids } = remember([LAPTOP, DESK], [win(1, ['https://a.test/'], at)]);
  const look = state => [win(1, ['https://a.test/'], at, state)];
  S.noteOpen(memory, look('normal'), ids);
  S.noteHidden(memory, look('minimized'), ids); // the system hides it
  S.noteOpen(memory, look('normal'), ids); // the user opens it on the laptop
  S.noteOpen(memory, look('minimized'), ids); // and later minimizes it
  S.noteHidden(memory, look('minimized'), ids); // the monitor returns
  const plan = S.planPutBack(memory, key, look('minimized'), ids, [LAPTOP, DESK]);
  assert.deepEqual([plan.back, plan.waiting], [[], [ids[1]]]);
});

test('an installed web app opened after the others is recognised, and is not a browser window on the same site', () => {
  const app = (id, urls, at, state = 'normal') => win(id, urls, at, state, { type: 'app' });
  const { memory, key, ids } = remember([LAPTOP, DESK], [app(1, ['https://mail.test/inbox'], [2000, 100, 1200, 900]), win(2, ['https://mail.test/inbox'], [100, 80, 1000, 700])]);
  // Chrome has started again. The browser window is there, the app is not.
  const browser = win(71, ['https://mail.test/inbox'], [100, 80, 1000, 700]);
  const first = S.bind(memory, {}, [browser], makeToken, 2000);
  assert.equal(first[71], ids[2], 'the browser window does not take the place of the app');
  // The user opens the app, on another of its pages.
  const opened = app(72, ['https://mail.test/sent'], [30, 30, 800, 600]);
  const later = S.bind(memory, first, [browser, opened], makeToken, 3000);
  assert.equal(later[72], ids[1]);
  assert.deepEqual(S.latecomers([browser, opened], later, first, {}).map(w => w.id), [72]);
  assert.equal(S.planPutBack(memory, key, [opened], later, [LAPTOP, DESK]).back[0].to.left, 2000);
  assert.deepEqual(S.latecomers([browser, opened], later, later, {}), [], 'only once: from now on it is a window like the others');
});

test('two apps on one site are told apart by the part of the site they use', () => {
  const app = (id, url, left) => win(id, [url], [left, 100, 800, 600], 'normal', { type: 'app' });
  const { memory, ids } = remember([LAPTOP, DESK], [app(1, 'https://office.test/mail/inbox/42', 2000)]);
  const both = S.bind(memory, ids, [app(1, 'https://office.test/mail/inbox/42', 2000), app(2, 'https://office.test/calendar/week', 3000)], makeToken, 2000);
  S.bind(memory, both, [app(2, 'https://office.test/calendar/week', 3000)], makeToken, 9000); // the calendar was seen last
  assert.equal(S.bind(memory, {}, [app(71, 'https://office.test/mail/', 0)], makeToken, 10000)[71], both[1]);
  assert.equal(S.bind(memory, {}, [app(72, 'https://office.test/calendar/', 0)], makeToken, 10000)[72], both[2]);
});

test('a memory written before these details existed still recognises its windows', () => {
  const { memory, ids } = remember([LAPTOP], [win(1, ['https://a.test/x/1'], [0, 0, 800, 600])]);
  for (const known of Object.values(memory.windows)) { delete known.type; delete known.sections; }
  assert.equal(S.bind(memory, {}, [win(9, ['https://a.test/x/1'], [0, 0, 800, 600])], makeToken, 2000)[9], ids[1]);
});

test('a browser window opened later is not a latecomer, one that was resting is, once it is in use', () => {
  const { ids } = remember([LAPTOP], [win(1, ['https://a.test/'], [0, 0, 800, 600]), win(2, ['https://b.test/'], [0, 0, 800, 600])]);
  const now = state => [win(1, ['https://a.test/'], [0, 0, 800, 600]), win(2, ['https://b.test/'], [0, 0, 800, 600], state)];
  assert.deepEqual(S.latecomers(now('normal'), ids, {}, {}), []);
  assert.deepEqual(S.latecomers(now('minimized'), ids, ids, { [ids[2]]: 'waiting' }), []);
  assert.deepEqual(S.latecomers(now('normal'), ids, ids, { [ids[2]]: 'waiting' }).map(w => w.id), [2]);
  assert.deepEqual(S.latecomers(now('normal'), ids, ids, { [ids[2]]: 'failed' }), []);
});

test('a full-screen window is never touched: someone may be presenting', () => {
  const { memory, key, ids } = remember([LAPTOP, DESK], [win(1, ['https://slides.test/'], [2000, 100, 1200, 900])]);
  const presenting = [win(1, ['https://slides.test/'], [0, 0, 1920, 1080], 'fullscreen')];
  const plan = S.planPutBack(memory, key, presenting, ids, [LAPTOP, DESK]);
  assert.deepEqual([plan.back, plan.rescue, plan.waiting], [[], [], [ids[1]]]);
  S.recordPlaces(memory, key, presenting, ids, 2000);
  assert.deepEqual([memory.setups[key].places[ids[1]].left, memory.setups[key].places[ids[1]].state], [2000, 'normal'], 'and full screen is not stored as its place');
});

test('a window that could not be moved does not lose its place', () => {
  const { memory, key, ids } = remember([LAPTOP, DESK], [win(1, ['https://a.test/'], [2000, 100, 1200, 900])]);
  S.recordPlaces(memory, key, [win(1, ['https://a.test/'], [0, 0, 1200, 900])], ids, 2000, { [ids[1]]: 'failed' });
  assert.equal(memory.setups[key].places[ids[1]].left, 2000);
});

test('rounding on scaled screens does not add up over many connections', () => {
  const { memory, key, ids } = remember([LAPTOP, DESK], [win(1, ['https://a.test/'], [2980, 76, 1204, 903])]);
  for (let day = 1; day <= 30; day++) {
    const place = memory.setups[key].places[ids[1]];
    // Every move comes back one pixel larger than asked.
    S.recordPlaces(memory, key, [win(1, ['https://a.test/'], [place.left, place.top, place.width, place.height + 1])], ids, 1000 + day);
  }
  assert.equal(memory.setups[key].places[ids[1]].height, 903);
  S.recordPlaces(memory, key, [win(1, ['https://a.test/'], [2990, 76, 1204, 903])], ids, 5000);
  assert.equal(memory.setups[key].places[ids[1]].left, 2990, 'a real move is still recorded');
});

test('maximized windows are judged by screen, not by exact pixels', () => {
  const place = { left: 1920, top: 0, width: 2560, height: 1400, state: 'maximized' };
  assert.equal(S.inPlace({ left: 1920, top: 0, width: 2560, height: 1440, state: 'maximized' }, place), true);
  assert.equal(S.inPlace({ left: 0, top: 0, width: 1920, height: 1080, state: 'maximized' }, place), false);
  assert.equal(S.inPlace({ left: 1920, top: 0, width: 2560, height: 1400, state: 'normal' }, place), false);
});

test('an out-of-sight window with no known place is brought onto the main screen', () => {
  const { memory, key, ids } = remember([LAPTOP], []);
  const lost = [win(5, ['https://a.test/'], [2400, 300, 900, 700])];
  const bound = S.bind(memory, ids, lost, makeToken, 2000);
  const plan = S.planPutBack(memory, key, lost, bound, [LAPTOP]);
  assert.equal(plan.back.length, 0);
  assert.equal(plan.rescue.length, 1);
  const { left, top, width, height } = plan.rescue[0].to;
  assert.ok(left >= 0 && top >= 0 && left + width <= 1920 && top + height <= 1080);
});

test('titles describe the setup in words the user knows, and a name wins', () => {
  I18N.select('en');
  const memory = S.emptyMemory();
  const title = displays => S.setupTitle(S.touchSetup(memory, S.setupKey(memory, displays), displays, 1));
  assert.equal(title([LAPTOP]), 'Laptop screen only');
  assert.equal(title([LAPTOP, DESK]), 'Laptop + 1 screen');
  assert.equal(title([LAPTOP, { ...display(1920, 0, 3000, 2000), name: 'DELL U2720Q' }]), 'Laptop + DELL U2720Q');
  assert.equal(title([display(0, 0, 1000, 900, { isPrimary: true, name: 'Generic PnP Monitor' }), display(1000, 0, 1000, 900)]), '2 screens');
  const setup = memory.setups[S.setupKey(memory, [LAPTOP, DESK])];
  setup.name = 'Office';
  assert.equal(S.setupTitle(setup), 'Office');
  assert.equal(S.setupDetail(setup), '1920 × 1080 + 2560 × 1440');
});

test('the memory stays small and keeps what the user named', () => {
  const memory = S.emptyMemory();
  for (let i = 0; i < S.MAX_SETUPS + 5; i++) {
    const displays = [display(0, 0, 1000 + i * 20, 900, { isPrimary: true })];
    const key = S.setupKey(memory, displays);
    S.touchSetup(memory, key, displays, i);
    if (i === 0) memory.setups[key].name = 'Old but named';
    memory.current = key;
  }
  for (let i = 0; i < S.MAX_WINDOWS + 10; i++) memory.windows[`w${i}`] = { pages: [], sites: [], seen: i };
  S.prune(memory, S.MAX_WINDOWS + 10);
  assert.equal(Object.keys(memory.setups).length, S.MAX_SETUPS);
  assert.ok(Object.values(memory.setups).some(setup => setup.name === 'Old but named'));
  assert.equal(Object.keys(memory.windows).length, S.MAX_WINDOWS);
  assert.ok(memory.windows[`w${S.MAX_WINDOWS + 9}`], 'the most recent windows stay');
});

test('damaged or foreign data is replaced by an empty memory', () => {
  for (const bad of [null, undefined, 42, {}, { version: 2, setups: {}, windows: {} }]) assert.deepEqual(S.readMemory(bad), S.emptyMemory());
});

// ---- Days that went wrong: see tests/e2e-baddays.js ----
const shows = (id, url, left = 100, more = {}) => S.sketch({ id, left, top: 50, width: 900, height: 700, state: 'normal', type: 'normal', tabs: [{ url }], ...more });
const counter = () => { let n = 0; return () => `t${++n}`; };

test('in calm moments a new window is new, even on the site of one that was closed', () => {
  const memory = S.emptyMemory();
  const token = counter();
  const [report] = Object.values(S.bind(memory, {}, [shows(1, 'https://a.test/document/report')], token, 1000));
  const letter = shows(2, 'https://a.test/document/letter');
  assert.notEqual(S.bind(memory, {}, [letter], token, 2000, false)[2], report);
  assert.equal(S.bind(structuredClone(memory), {}, [shows(3, 'https://a.test/document/report')], token, 3000, false)[3], report, 'the same page is the same window');
});

test('just after a start another page of the same site is good enough', () => {
  const memory = S.emptyMemory();
  const token = counter();
  const [first] = Object.values(S.bind(memory, {}, [shows(1, 'https://a.test/tickets/1')], token, 1000));
  assert.equal(S.bind(memory, {}, [shows(2, 'https://a.test/tickets/9')], token, 2000, true)[2], first);
});

test('a window whose site has sent it to log in is known by its place, if only one was there', () => {
  const memory = S.emptyMemory();
  const token = counter();
  const ids = S.bind(memory, {}, [shows(1, 'https://crm.test/', 100), shows(2, 'https://bank.test/', 1200)], token, 1000);
  const places = { [ids[1]]: { left: 100, top: 50, width: 900, height: 700, state: 'normal' }, [ids[2]]: { left: 1200, top: 50, width: 900, height: 700, state: 'normal' } };
  const login = shows(11, 'https://login.test/a', 1200);
  assert.equal(S.bind(structuredClone(memory), {}, [login], token, 2000, true, places)[11], ids[2]);
  assert.ok(!Object.values(ids).includes(S.bind(structuredClone(memory), {}, [shows(12, 'https://login.test/a', 500)], token, 2000, true, places)[12]), 'nobody was there');
  const both = S.bind(structuredClone(memory), {}, [login, shows(13, 'https://login.test/b', 1200)], token, 2000, true, places);
  assert.ok(!Object.values(ids).includes(both[11]) && !Object.values(ids).includes(both[13]), 'two at the same place: neither is taken for it');
  assert.ok(!Object.values(ids).includes(S.bind(structuredClone(memory), {}, [shows(14, 'chrome://newtab/', 1200)], token, 2000, true, places)[14]), 'Chrome opens an empty window there too');
});

test('what was noted about a closed window does not pass to another', () => {
  const held = { a: 'waiting', b: 'failed' };
  S.forgetClosed(held, { 7: 'b' });
  assert.deepEqual(held, { b: 'failed' });
});

test('the same windows with the same ids: the extension was updated, Chrome was not started', () => {
  const memory = S.emptyMemory();
  memory.ids = S.bind(memory, {}, [shows(1, 'https://a.test/'), shows(2, 'https://b.test/')], counter(), 1000);
  assert.deepEqual(S.sameWindows(memory, [shows(1, 'https://a.test/'), shows(2, 'https://b.test/other'), shows(3, 'https://c.test/')]), memory.ids);
  assert.equal(S.sameWindows(memory, [shows(8, 'https://a.test/')]), null, 'other ids: Chrome has started');
  assert.equal(S.sameWindows(memory, [shows(1, 'https://elsewhere.test/')]), null, 'an id used again after a crash');
  assert.equal(S.sameWindows(S.emptyMemory(), [shows(1, 'https://a.test/')]), null);
});

test('when a window leaves a layout, those after it move up by one', () => {
  const memory = S.emptyMemory();
  memory.windows = { a: { of: { Day: 0 } }, b: { of: { Day: 1, Night: 1 } }, c: { of: { Day: 2 } } };
  S.removeWindowOf(memory, 'Day', 1);
  assert.deepEqual(memory.windows, { a: { of: { Day: 0 } }, b: { of: { Night: 1 } }, c: { of: { Day: 1 } } });
});

test('two places with the same screen are told apart by its name, when there is one', () => {
  const memory = S.emptyMemory();
  const laptop = { id: '1', isPrimary: true, isInternal: true, name: '', bounds: { left: 0, top: 0, width: 1920, height: 1080 } };
  const second = name => [laptop, { id: '2', isPrimary: false, name, bounds: { left: 1920, top: 0, width: 1920, height: 1080 } }];
  const desk = S.setupKey(memory, second('DELL U2419H'));
  S.touchSetup(memory, desk, second('DELL U2419H'), 1);
  assert.equal(S.setupKey(memory, second('DELL U2419H')), desk);
  assert.equal(S.setupKey(memory, second('Generic PnP Monitor')), desk, 'a name that says nothing');
  const room = S.setupKey(memory, second('EPSON PJ'));
  assert.notEqual(room, desk);
  S.touchSetup(memory, room, second('EPSON PJ'), 2);
  assert.equal(S.setupKey(memory, second('EPSON PJ')), room);
  assert.equal(S.setupKey(memory, second('DELL U2419H')), desk);

  const older = S.emptyMemory(); // remembered when the system gave no name
  const key = S.setupKey(older, second(''));
  S.touchSetup(older, key, second(''), 1);
  assert.equal(S.setupKey(older, second('DELL U2419H')), key);
  S.touchSetup(older, key, second('DELL U2419H'), 2);
  assert.notEqual(S.setupKey(older, second('EPSON PJ')), key, 'from then on it has that name');
});

test('after a start it is known which windows did not come back', () => {
  const memory = S.emptyMemory();
  let n = 0;
  const page = (id, url, more = {}) => S.sketch({ id, left: 0, top: 0, width: 800, height: 600, state: 'normal', type: 'normal', tabs: [{ url }], ...more });
  const ids = S.bind(memory, {}, [page(1, 'https://a.test/'), page(2, 'https://b.test/', { state: 'minimized' }), page(3, 'https://chat.test/', { type: 'app' }), page(4, 'chrome://newtab/')], () => `t${n++}`, 100);
  const last = S.lastBoxes(memory);
  assert.equal(Object.keys(last).length, 4);
  const nothing = S.cameBack(memory, last, {});
  assert.deepEqual([nothing.here, nothing.gone.length], [0, 2], 'the minimized one counts, web apps and empty windows do not');
  const one = S.cameBack(memory, last, { 9: ids[1] });
  assert.deepEqual([one.here, one.gone], [1, [ids[2]]]);
});

test('windows closed one after the other just before the end are missed too, those closed on purpose are not', () => {
  const MINUTE = 60 * 1000;
  const page = (id, url) => S.sketch({ id, left: 0, top: 0, width: 800, height: 600, state: 'normal', type: 'normal', tabs: [{ url }] });
  const all = ['mail', 'docs', 'news', 'chat'].map((name, i) => page(i + 1, `https://${name}.test/`));
  // times: when each of the first windows was closed. The others are open until the end.
  const evening = (...times) => {
    const memory = S.emptyMemory();
    let n = 0;
    let ids = S.bind(memory, {}, all, () => `t${n++}`, 1000);
    times.forEach((at, i) => {
      const next = S.bind(memory, ids, all.slice(i + 1), () => `t${n++}`, at);
      S.noteClosed(memory, ids, next, at);
      ids = next;
    });
    return { memory, last: S.lastBoxes(memory), ids };
  };
  const at = 10 * MINUTE;
  const one = evening(at, at + 2000, at + 4000);
  assert.deepEqual(S.cameBack(one.memory, one.last, { 9: 't3' }), { here: 1, gone: ['t2', 't1', 't0'] });
  assert.deepEqual(S.cameBack(one.memory, one.last, {}), { here: 0, gone: ['t3', 't2', 't1', 't0'] }, 'Chrome reopens nothing at all');
  const slow = evening(at, at + 5 * MINUTE, at + 5 * MINUTE + 30000);
  assert.deepEqual(S.cameBack(slow.memory, slow.last, { 9: 't3' }).gone, ['t2', 't1'], 'the first was closed well before');
  const tidy = evening(at, at + 2000);
  assert.deepEqual(S.cameBack(tidy.memory, tidy.last, { 8: 't2', 9: 't3' }), { here: 2, gone: [] }, 'two were open at the end and both are back');
  one.memory.since = at + 1000;
  assert.deepEqual(S.cameBack(one.memory, one.last, { 9: 't3' }).gone, ['t2', 't1'], 'the first was closed before Chrome was started the last time');
  S.bind(one.memory, { 5: 't0' }, [page(5, 'https://mail.test/')], () => 'new', at + MINUTE);
  assert.equal(one.memory.windows.t0.closed, undefined, 'open again');
});

test('the missing windows are found in what Chrome lists as closed, each once', () => {
  const memory = S.emptyMemory();
  let n = 0;
  const page = (id, ...urls) => S.sketch({ id, left: 0, top: 0, width: 800, height: 600, state: 'normal', type: 'normal', tabs: urls.map(url => ({ url })) });
  S.bind(memory, {}, [page(1, 'https://mail.test/inbox'), page(2, 'https://docs.test/a', 'https://docs.test/b'), page(3, 'https://news.test/')], () => `t${n++}`, 1000);
  const entry = (id, at, ...urls) => ({ id, at, tabs: urls.map(url => ({ url })) });
  const closed = [entry('new mail', 90, 'https://mail.test/inbox'), entry('docs', 80, 'https://docs.test/a', 'https://docs.test/b', 'https://docs.test/c'), entry('old mail', 20, 'https://mail.test/inbox'), entry('other', 95, 'https://elsewhere.test/')];
  assert.deepEqual([...S.findClosed(memory, ['t0', 't1', 't2'], closed)].sort(), [['t0', 'new mail'], ['t1', 'docs']]);
  assert.equal(S.findClosed(memory, ['t2'], closed).size, 0, 'nothing else is opened in its place');
});

test('which window is which in a layout can be noted and put back', () => {
  const memory = S.emptyMemory();
  memory.windows = { a: { of: { Day: 0 } }, b: { of: { Day: 1, Night: 0 } }, c: { of: { Day: 2 } } };
  const owners = S.ownersOf(memory, 'Day');
  S.removeWindowOf(memory, 'Day', 0);
  assert.deepEqual(S.ownersOf(memory, 'Day'), { b: 0, c: 1 });
  S.setOwners(memory, 'Day', owners);
  assert.deepEqual(S.ownersOf(memory, 'Day'), { a: 0, b: 1, c: 2 });
  assert.deepEqual(S.ownersOf(memory, 'Night'), { b: 0 }, 'other layouts are not touched');
});
