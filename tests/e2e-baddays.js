// Days that went wrong: a crash on the way to the desk, a login that expired overnight, a
// monitor that goes dark for a moment, a page that refuses to close. Found in December
// 2026 by somebody who was asked to find them; every check says what should happen.
//   node tests/e2e-baddays.js [name ...]    (headless: needs no display)
const http = require('http');
const { LAPTOP, DESK, check, wait, until, same, desk, main } = require('./harness.js');

// Sites on *.localhost. night: the login has expired, company sites send to the login page.
// A page called /form asks before it closes, once somebody has typed in it.
async function sites() {
  const state = { night: false, n: 0 };
  let port = 7000;
  const at = (site, path = '/') => `http://${site}.localhost:${port}${path}`;
  const goes = (url) => { const { hostname } = new URL(url); return state.night && /^(crm|tickets)\./.test(hostname) ? at('login', `/authorize?state=${++state.n}`) : null; };
  const server = http.createServer((req, res) => {
    const to = goes(`http://${req.headers.host}${req.url}`);
    res.setHeader('cache-control', 'no-store'); // or Chrome shows its copy after a restart
    if (to) { res.statusCode = 302; res.setHeader('location', to); return res.end(); }
    res.setHeader('content-type', 'text/html');
    return res.end(`<!doctype html><title>${req.headers.host.split('.')[0]} ${req.url}</title><input><script>let typed = false; oninput = () => { typed = true; }; onbeforeunload = (e) => { if (typed) e.preventDefault(); };</script>`);
  });
  await new Promise(resolve => server.listen(0, resolve));
  port = server.address().port;
  return { at, state, close: () => { server.closeAllConnections(); server.close(); } };
}

const box = ([left, top, width, height]) => ({ left, top, width, height });
const open = (d, url, at) => d.page.evaluate(o => chrome.windows.create(o).then(w => w.id), { url, ...box(at) });
// [[address without its site, left], ...] of the ordinary windows, whatever the page that asks.
const seen = (d, from = d.page) => from.evaluate(() => chrome.windows.getAll({ populate: true, windowTypes: ['normal'] })
  .then(ws => ws.flatMap(w => w.tabs.map(t => [(t.url || t.pendingUrl).replace(/^https?:\/\/[^/]+/, ''), w.left, (t.url || t.pendingUrl)])).filter(([, , url]) => url.startsWith('http'))));
const paths = async d => (await seen(d)).map(([path]) => path);
const close = (d, id) => d.page.evaluate(w => chrome.windows.remove(w), id);
const go = (d, id, url) => d.page.evaluate(([w, u]) => chrome.tabs.query({ windowId: w }).then(([t]) => chrome.tabs.update(t.id, { url: u })), [id, url]);
const layout = (...windows) => ({ displays: [{ id: 'x', isPrimary: true, bounds: LAPTOP, workArea: LAPTOP }, { id: 'y', isPrimary: false, bounds: DESK, workArea: DESK }],
  windows: windows.map(([url, at]) => ({ ...box(at), displayId: at[0] >= DESK.left ? 'y' : 'x', tabs: [{ url, active: true }] })) });
const link = async (d, name) => { await wait(1500); const { current } = await d.settled(2); await d.ask({ action: 'setSetupAction', key: current, then: 'layout', layout: name }); return current; };
const AWAY = [40, 40, 900, 700];
const HOME = [2100, 120, 1100, 850];
const tabOf = (d, path) => d.page.evaluate(p => chrome.tabs.query({}).then(ts => ts.find(t => (t.url || '').endsWith(p))), path);
const leave = async (d, ...ids) => { await d.monitors.unplug(DESK.left); for (const id of ids) await d.move(id, box(AWAY)); await d.settled(1); await wait(4500); };
const arrive = async (d) => { await d.monitors.plug(DESK); await d.settled(2); await wait(6500); };
const atDesk = async (d, key) => Object.values((await d.memory()).setups[key].places).map(p => p.left);

const cases = {
  async crash() {
    let d = await desk();
    const { base } = d.web;
    const docs = await d.make('/docs', [2100, 120, 1100, 850]);
    await wait(2500);
    const key = (await d.screens()).current;
    await leave(d, docs);
    const { userData } = d;
    await d.ctx.close();
    d = await desk({ profile: userData }); // after a crash Chrome does not reopen the windows: it offers "Restore"
    await wait(8000);
    const again = await open(d, `${base}/docs`, AWAY); // the click on it
    await wait(5000);
    check('crash: a window restored by hand goes to its place at the desk', same(await d.box(again), [2100, 120, 1100, 850]), await d.box(again));
    check('crash: its place at the desk is not forgotten', (await atDesk(d, key)).includes(2100), await atDesk(d, key));
    return d;
  },
  async stranger() {
    const d = await desk();
    const report = await d.make('/document/report', [2100, 100, 1200, 900]);
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Day' });
    await link(d, 'Day');
    await close(d, report);
    await wait(1500);
    const letter = await d.make('/document/letter', [200, 100, 900, 700]);
    await wait(1500);
    await leave(d);
    await arrive(d);
    check('stranger: the page of the layout opens again', (await paths(d)).includes('/document/report'), await paths(d));
    check('stranger: another document of the same site stays where the user put it', same(await d.box(letter), [200, 100, 900, 700]), await d.box(letter));
    return d;
  },
  async jump() {
    const d = await desk();
    const report = await d.make('/document/report', [2100, 120, 1100, 850]);
    await wait(2500);
    await d.move(report, { state: 'minimized' });
    await wait(1500);
    await leave(d);
    await arrive(d);
    await close(d, report);
    await wait(2000);
    const letter = await d.make('/document/letter', [200, 100, 900, 700]);
    await wait(3000);
    check('jump: a brand-new window stays where the user opens it', same(await d.box(letter), [200, 100, 900, 700]), await d.box(letter));
    return d;
  },
  async login() {
    const web = await sites();
    let d = await desk();
    const crm = await open(d, web.at('crm', '/deals'), [2000, 60, 1100, 850]);
    const news = await open(d, web.at('search', '/'), [3200, 60, 1100, 850]);
    await wait(2500);
    await leave(d, crm, news);
    await go(d, news, web.at('article', '/today')); // a link in the last window used, and nothing after it
    await wait(3000);
    const { userData } = d;
    await d.ctx.close();
    web.state.night = true;
    d = await desk({ profile: userData, args: ['--restore-last-session'] });
    await wait(12000);
    const now = await seen(d);
    check('login: a window whose site asks to log in again is at the desk', now.some(([path, left]) => path.startsWith('/authorize') && left === 2000), now);
    check('login: so is the last window used, though its page had changed', now.some(([path, left]) => path === '/today' && left === 3200), now);
    web.close();
    return d;
  },
  async blink() {
    const d = await desk();
    const chat = await d.make('/chat', [2000, 60, 900, 700]);
    const board = await d.make('/board', [3000, 60, 1000, 900]);
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Day' });
    await link(d, 'Day');
    await close(d, board);
    await d.move(chat, { left: 300, top: 200 });
    await wait(1500);
    await d.monitors.unplug(DESK.left);
    await wait(300);
    await d.monitors.plug(DESK);
    await wait(8000);
    check('blink: what the user had closed stays closed', !(await paths(d)).includes('/board'), await paths(d));
    check('blink: what the user had moved stays there', (await d.box(chat))[0] === 300, await d.box(chat));
    return d;
  },
  async sleep() {
    const d = await desk();
    const chat = await d.make('/chat', [2000, 60, 900, 700]);
    const board = await d.make('/board', [3000, 60, 1000, 900]);
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Day' });
    await link(d, 'Day');
    await leave(d, chat, board);
    await arrive(d); // the layout opens
    await close(d, board);
    await wait(6000);
    await d.monitors.unplug(DESK.left); // the monitor goes to sleep, nobody is there
    await d.settled(1);
    await wait(3000);
    await arrive(d);
    check('sleep: what the user had closed stays closed when the monitor wakes up', !(await paths(d)).includes('/board'), await paths(d));
    check('sleep: and the others are back', (await d.box(chat))[0] === 2000, await d.box(chat));
    await d.monitors.unplug(DESK.left); // away with the laptop, and at work on it
    await d.settled(1);
    await wait(3000);
    await d.make('/work', [60, 60, 900, 700]);
    await wait(2000);
    await arrive(d);
    check('sleep: after working somewhere else the layout opens as usual', (await paths(d)).includes('/board'), await paths(d));
    return d;
  },
  async update() {
    const d = await desk();
    await d.developerMode();
    const chat = await d.make('/chat', [2000, 60, 900, 700]);
    const board = await d.make('/board', [3000, 60, 1000, 900]);
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Day' });
    await link(d, 'Day');
    await close(d, board);
    await d.move(chat, { left: 300, top: 200 });
    await wait(1500);
    const old = d.worker();
    await d.page.evaluate(() => chrome.runtime.reload()).catch(() => {});
    await until(d.worker, worker => worker && worker !== old);
    await wait(9000);
    const now = (await seen(d, d.worker())).map(([path, left]) => [path, left]);
    check('update: an update of the extension moves and opens nothing', same(now, [['/chat', 300]]), now);
    return d;
  },
  async samePage() {
    const d = await desk({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] }); // nobody is contacted
    const [MAIL, CALENDAR] = ['https://outlook.office.com/mail/', 'https://outlook.office.com/calendar/view/week'];
    const [ERRORS, SALES] = ['https://kibana.test/app/dashboards#/view/errors', 'https://kibana.test/app/dashboards#/view/sales'];
    await d.ask({ action: 'savePreset', presetName: 'Office', layoutData: layout([MAIL, [60, 60, 900, 800]], [CALENDAR, [2100, 60, 1000, 900]]) });
    await d.ask({ action: 'savePreset', presetName: 'Wall', layoutData: layout([ERRORS, [60, 60, 900, 800]], [SALES, [2100, 60, 1000, 900]]) });
    await open(d, CALENDAR, [100, 80, 900, 700]);
    await open(d, SALES, [100, 80, 900, 700]);
    await wait(1500);
    await d.ask({ action: 'applyPreset', presetName: 'Office' });
    await d.ask({ action: 'applyPreset', presetName: 'Wall' });
    await wait(2500);
    const urls = (await seen(d)).map(([, , url]) => url);
    check('same page: with the calendar open, a layout with mail and calendar opens the mail', urls.some(url => url.includes('/mail')) && urls.filter(url => url.includes('/calendar')).length === 1, urls);
    check('same page: with one dashboard open, the other one opens', urls.includes(ERRORS) && urls.filter(url => url === SALES).length === 1, urls);
    return d;
  },
  async refuses() {
    const web = await sites();
    const d = await desk();
    await d.ask({ action: 'savePreset', presetName: 'Form', layoutData: layout([web.at('crm', '/form'), [60, 60, 900, 800]]) });
    await d.ask({ action: 'savePreset', presetName: 'Other', layoutData: layout([web.at('news', '/other'), [900, 60, 900, 800]]) });
    await d.ask({ action: 'applyPreset', presetName: 'Form' });
    await wait(5000);
    await d.ctx.pages().find(p => p.url().endsWith('/form')).locator('input').pressSequentially('half a sentence'); // Playwright answers "Cancel" to the dialog by itself
    const answer = (message, ms = 15000) => Promise.race([d.ask(message), wait(ms).then(() => null)]);
    await answer({ action: 'undoLastApply' });
    const next = await answer({ action: 'applyPreset', presetName: 'Other' });
    check('refuses: after "Cancel" in a page that asks before closing, layouts can still be applied', next !== null, 'no answer in 15 seconds');
    web.close();
    return d;
  },
  async presentation() {
    const d = await desk();
    const slides = await d.make('/slides', [2100, 120, 1100, 850]);
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Meeting room' });
    await link(d, 'Meeting room');
    await leave(d, slides);
    await d.move(slides, { state: 'fullscreen' });
    await wait(1500);
    await arrive(d);
    const { state } = (await d.windows()).get(slides);
    check('presentation: a linked layout leaves a full-screen window alone', state === 'fullscreen', state);
    return d;
  },
  async waiting() {
    const d = await desk();
    const docs = await d.make('/docs', [2100, 120, 1100, 850]);
    await wait(2500);
    await d.ask({ action: 'savePreset', presetName: 'Focus', layoutData: layout([`${d.web.base}/docs`, [100, 60, 1500, 900]]) });
    await leave(d, docs);
    await d.move(docs, { state: 'minimized' });
    await wait(1500);
    await arrive(d);
    await d.ask({ action: 'applyPreset', presetName: 'Focus' });
    await wait(3500);
    check('waiting: a window stays where the layout just applied has put it', same(await d.box(docs), [100, 60, 1500, 900]), await d.box(docs));
    return d;
  },
  async wrongUndo() {
    const d = await desk();
    await d.ask({ action: 'savePreset', presetName: 'Day', layoutData: layout([`${d.web.base}/day`, [60, 60, 800, 700]]) });
    await d.ask({ action: 'savePreset', presetName: 'Code', layoutData: layout([`${d.web.base}/code`, [900, 60, 800, 700]]) });
    await link(d, 'Day');
    await leave(d);
    await arrive(d);
    await d.ask({ action: 'applyPreset', presetName: 'Code' });
    await wait(1500);
    const { done } = await d.screens(); // the popup: "Day" opened at 9:00 [Undo]
    await d.ask({ action: 'undoPutBack' });
    await wait(1000);
    check(`undo: Undo of "${done && done.layout}" does not close the windows of "Code"`, (await paths(d)).includes('/code'), await paths(d));
    return d;
  },
  async leftOut() {
    const d = await desk();
    const ids = [await d.make('/a', [100, 60, 900, 700]), await d.make('/b', [2000, 60, 900, 700]), await d.make('/c', [3000, 60, 900, 700])];
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Work' });
    await d.monitors.unplug(DESK.left);
    for (const id of ids.slice(1)) await d.move(id, { state: 'minimized' }); // as Windows 11 does
    await d.settled(1);
    await wait(3000);
    const { message } = await d.ask({ action: 'updateCurrentLayout', presetName: 'Work' });
    const kept = (await d.ask({ action: 'getPresets' })).presets.Work.windows.flatMap(w => w.tabs.map(t => new URL(t.url).pathname));
    check('left out: Update keeps the minimized windows, or says that they are gone', ['/b', '/c'].every(p => kept.includes(p)) || /minimi/i.test(message), { message, kept });
    return d;
  },
  async rename() {
    const d = await desk();
    await d.ask({ action: 'savePreset', presetName: 'Accounts', layoutData: layout([`${d.web.base}/accounts`, [900, 60, 800, 700]]) });
    await d.ask({ action: 'savePreset', presetName: 'Work', layoutData: layout([`${d.web.base}/work`, [60, 60, 800, 700]]) });
    await d.ask({ action: 'setShortcutSlot', index: 1, presetName: 'Work' });
    await link(d, 'Work');
    await d.ask({ action: 'renamePreset', presetName: 'Work', newName: 'Office' });
    await d.ask({ action: 'undoPresetChange' });
    await d.worker().evaluate(() => chrome.commands.onCommand.dispatch('apply-preset-1'));
    await wait(2500);
    check('rename: after Rename and Undo the shortcut applies the same layout as before', same(await paths(d), ['/work']), await paths(d));
    for (const [id, w] of await d.windows()) if (w.type === 'normal' && w.left === 60) await close(d, id);
    await leave(d);
    await arrive(d);
    check('rename: and the layout still opens by itself', (await paths(d)).includes('/work'), await paths(d));
    return d;
  },
  async ignored() {
    const d = await desk();
    const docs = await d.make('/docs', [2100, 120, 1100, 850]);
    await wait(2500);
    const key = (await d.screens()).current;
    await d.ask({ action: 'setScreenMode', mode: 'ask' });
    for (const left of [3000, 3050]) {
      await leave(d, docs);
      await d.monitors.plug(DESK);
      await d.settled(2, s => s.offer);
      await d.move(docs, { left, top: 300, width: 1000, height: 900 }); // by hand, as every morning
      await wait(2500);
      check('ignored: a click still puts it back, for a while', (await d.screens()).offer !== null && (await atDesk(d, key)).includes(left === 3000 ? 2100 : 3000), await atDesk(d, key));
      await d.page.evaluate(() => chrome.storage.session.get('screenState').then(({ screenState: s }) => chrome.storage.session.set({ screenState: { ...s, offer: { ...s.offer, at: s.offer.at - 11 * 60 * 1000 } } }))); // eleven minutes later
      await d.make('/anything', [60, 60, 800, 600]);
      await wait(2500);
    }
    check('ignored: who never answers "Ask me first" still gets the arrangement of today remembered', (await atDesk(d, key)).some(left => left >= 3000), await atDesk(d, key));
    return d;
  },
  async firstSeconds() {
    const d = await desk();
    const docs = await d.make('/docs', [2100, 120, 1100, 850]);
    await wait(2500);
    await leave(d, docs);
    await d.move(docs, { focused: true });
    await d.monitors.plug(DESK);
    await until(() => d.box(docs), b => b[0] === 2100, 8000, 20);
    await wait(300);
    await d.move(docs, { left: 3000, top: 400, width: 1000, height: 800 }); // dropped there by hand
    await wait(4000);
    check('first seconds: a window dragged right after docking stays there', same(await d.box(docs), [3000, 400, 1000, 800]), await d.box(docs));
    return d;
  },
  async undoGone() {
    const d = await desk();
    const { base } = d.web;
    await d.make('/calendar', [2300, 200, 900, 700]);
    const mail = await d.make('/mail', [100, 60, 900, 700]);
    await wait(1500);
    await d.ask({ action: 'savePreset', presetName: 'Mail', layoutData: { displays: [], windows: [{ ...box([60, 40, 1200, 900]), tabs: [{ url: `${base}/mail`, active: true }, { url: `${base}/calendar` }, { url: `${base}/tasks` }] }] } });
    await d.ask({ action: 'applyPreset', presetName: 'Mail' });
    await wait(4000);
    await d.monitors.unplug(DESK.left);
    await d.settled(1);
    await wait(1500);
    const undone = await d.ask({ action: 'undoLastApply' });
    check('undo gone: Undo works after the monitor has been unplugged', undone.success === true && !(await paths(d)).includes('/tasks') && same(await d.box(mail), [100, 60, 900, 700]), { undone, open: await paths(d) });
    return d;
  },

  // ---- Found by whoever checked the corrections of the first fourteen ----

  // After a crash Chrome puts the first window into the empty one that is already open:
  // "The first set of tabs is added to the existing browser", session_restore.cc.
  async oneWindow() {
    let d = await desk();
    const { base } = d.web;
    const docs = await d.make('/docs', HOME);
    await wait(2500);
    await leave(d, docs);
    const { userData } = d;
    await d.ctx.close();
    d = await desk({ profile: userData });
    await wait(8000);
    const empty = await d.page.evaluate(() => chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }).then(([w]) => ({ id: w.id, tab: w.tabs[0].id })));
    await d.page.evaluate(([w, url, tab]) => chrome.tabs.create({ windowId: w, url, active: true }).then(() => chrome.tabs.remove(tab)), [empty.id, `${base}/docs`, empty.tab]);
    await wait(5000);
    check('one window: restored after a crash into the empty window, it goes to its place too', same(await d.box(empty.id), HOME), await d.box(empty.id));
    return d;
  },
  // The last thing done at the desk is a look at another tab. Then the monitor sleeps.
  async tabThenSleep() {
    const d = await desk();
    const { base } = d.web;
    const win = (left, ...pages) => ({ left, top: 60, width: 900, height: 700, displayId: 'y', tabs: pages.map((p, i) => ({ url: base + p, active: i === 0 })) });
    await d.ask({ action: 'savePreset', presetName: 'Day', layoutData: { displays: [{ id: 'y', isPrimary: false, bounds: DESK, workArea: DESK }], windows: [win(2000, '/chat', '/news'), win(3000, '/board')] } });
    await link(d, 'Day');
    await leave(d); await arrive(d); // the layout opens
    await wait(6000);
    await close(d, (await tabOf(d, '/board')).windowId);
    await wait(6000);
    await d.page.evaluate(id => chrome.tabs.update(id, { active: true }), (await tabOf(d, '/news')).id);
    await wait(3000);
    await d.monitors.unplug(DESK.left); await d.settled(1); await wait(3000); // asleep, nobody is there
    await arrive(d);
    check('tab, then sleep: what the user had closed stays closed', !(await paths(d)).includes('/board'), await paths(d));
    return d;
  },
  // macOS and Windows 10 move the window in front onto the laptop by themselves.
  async systemMoves() {
    const d = await desk();
    const { base } = d.web;
    await d.ask({ action: 'savePreset', presetName: 'Day', layoutData: layout([`${base}/chat`, [2000, 60, 900, 700]], [`${base}/board`, [3000, 60, 900, 700]]) });
    await link(d, 'Day');
    await leave(d); await arrive(d);
    await wait(6000);
    await close(d, (await tabOf(d, '/board')).windowId);
    const chat = (await tabOf(d, '/chat')).windowId;
    await d.move(chat, { focused: true });
    await wait(6000);
    await d.monitors.unplug(DESK.left); await d.move(chat, box(AWAY)); await d.settled(1); await wait(3000);
    await arrive(d);
    check('system moves: the move of the system is not taken for the user at work', !(await paths(d)).includes('/board'), await paths(d));
    return d;
  },
  // Full screen while docking, with a linked layout. And afterwards?
  async afterPresentation() {
    const d = await desk();
    const slides = await d.make('/slides', HOME);
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Room' });
    const key = await link(d, 'Room');
    await leave(d, slides);
    await d.move(slides, { state: 'fullscreen' }); await wait(1500);
    await arrive(d);
    await d.move(slides, { state: 'normal' }); await wait(4000);
    check('after the presentation: the window goes to its place when it leaves full screen', same(await d.box(slides), HOME), await d.box(slides));
    check('after the presentation: and the place is still known', (await atDesk(d, key)).includes(HOME[0]), await atDesk(d, key));
    return d;
  },
  // A layout linked to the screens has other windows too. They do not open during a
  // presentation: the layout waits for a click.
  async duringPresentation() {
    const d = await desk();
    const { base } = d.web;
    const slides = await d.make('/slides', AWAY);
    await d.ask({ action: 'savePreset', presetName: 'Room', layoutData: layout([`${base}/slides`, HOME], [`${base}/notes`, [3300, 60, 900, 700]]) });
    await link(d, 'Room');
    await leave(d, slides);
    await d.move(slides, { state: 'fullscreen' }); await wait(1500);
    await arrive(d);
    const now = await d.screens();
    check('during a presentation: nothing opens and nothing moves', (await d.windows()).get(slides).state === 'fullscreen' && !(await paths(d)).includes('/notes'), await paths(d));
    check('during a presentation: the layout waits for a click', now.offer && now.offer.layout === 'Room', now.offer);
    await d.move(slides, { state: 'normal' }); await wait(1500);
    await d.ask({ action: 'putBack' });
    check('during a presentation: and opens with it', (await until(() => paths(d), open => open.includes('/notes'))).includes('/notes') && same(await d.box(slides), HOME), await d.box(slides));
    return d;
  },
  // "Apply and close the others": whoever thinks for three seconds and then clicks "Leave".
  async slowLeave() {
    const web = await sites();
    const d = await desk();
    await d.ask({ action: 'savePreset', presetName: 'Work', layoutData: layout([web.at('work', '/work'), [60, 60, 900, 700]]) });
    await open(d, web.at('site', '/form'), [300, 100, 900, 700]);
    await wait(1500);
    const page = d.ctx.pages().find(p => p.url().endsWith('/form'));
    await page.locator('input').pressSequentially('half a sentence');
    page.on('dialog', dialog => setTimeout(() => dialog.accept().catch(() => {}), 3000));
    await d.ask({ action: 'applyPreset', presetName: 'Work', behavior: 'close_all' });
    await wait(5000);
    await d.ask({ action: 'undoLastApply' });
    await wait(2500);
    check('slow answer: a window that closed late still comes back with Undo, once', (await paths(d)).filter(p => p === '/form').length === 1, await paths(d));
    web.close();
    return d;
  },
  // Screen memory switched off: layouts only.
  async memoryOff() {
    const d = await desk();
    const { base } = d.web;
    await d.ask({ action: 'savePreset', presetName: 'Read', layoutData: layout([`${base}/a`, [60, 60, 900, 700]]) });
    await d.ask({ action: 'setScreenMode', mode: 'off' });
    const first = await d.make('/a', [300, 100, 900, 700]); await wait(2500);
    await d.make('/other', [500, 200, 900, 700]); await wait(2500);
    await go(d, first, `${base}/b`);
    await wait(4000);
    await d.ask({ action: 'applyPreset', presetName: 'Read' }); await wait(2000);
    check('memory off: a layout goes by what the tabs show now', (await paths(d)).includes('/a'), await paths(d));
    return d;
  },
  // One window taken out of a linked layout, then Undo. People have gone on to other documents.
  async removeUndo() {
    const d = await desk();
    const { base } = d.web, ids = {};
    for (const [k, left] of [['a', 2000], ['b', 2850], ['c', 3700]]) ids[k] = await d.make(`/doc/${k}`, [left, 60, 700, 600]);
    await wait(500);
    await d.ask({ action: 'saveCurrentLayout', presetName: 'Day' });
    await link(d, 'Day');
    for (const k of 'abc') await go(d, ids[k], `${base}/doc/${k}2`);
    await wait(2500);
    const first = (await d.ask({ action: 'getPresets' })).presets.Day.windows.findIndex(w => w.tabs[0].url.endsWith('/doc/a'));
    await d.ask({ action: 'removeWindow', presetName: 'Day', windowIndex: first });
    await d.ask({ action: 'undoPresetChange' });
    await leave(d); await d.make('/work', [60, 60, 900, 700]); await wait(6500);
    await arrive(d);
    check('undo of a removal: every window of the layout keeps its own place', same([(await d.box(ids.b))[0], (await d.box(ids.c))[0]], [2850, 3700]), [await d.box(ids.b), await d.box(ids.c)]);
    return d;
  },
  // Forty tabs in the main window, and a ready-made layout that asks for two of them.
  async fortyTabs() {
    const d = await desk();
    const { base } = d.web;
    const main = await d.make('/mail', [60, 40, 1700, 1000]);
    await d.page.evaluate(([w, b]) => Promise.all(Array.from({ length: 39 }, (_, i) => chrome.tabs.create({ windowId: w, url: `${b}${i ? `/page${i}` : '/calendar'}`, active: false }))), [main, base]);
    await wait(2000);
    await d.ask({ action: 'savePreset', presetName: 'Day', layoutData: { ...layout([`${base}/mail`, [2000, 60, 900, 700]]), windows: [{ ...box([2000, 60, 900, 700]), displayId: 'y', tabs: ['/mail', '/calendar'].map(p => ({ url: base + p })) }] } });
    await d.ask({ action: 'applyPreset', presetName: 'Day' }); await wait(1000);
    const mail = await tabOf(d, '/mail');
    const of = id => d.page.evaluate(w => chrome.tabs.query({ windowId: w }).then(ts => ts.length), id);
    check('forty tabs: the main window stays as it is, the layout gets a window for its pages', mail.windowId !== main && same(await d.box(main), [60, 40, 1700, 1000]) && await of(mail.windowId) === 2 && await of(main) === 38, [await d.box(main), await of(main)]);
    await d.ask({ action: 'undoLastApply' }); await wait(1000);
    check('forty tabs: and Undo gives them back', (await tabOf(d, '/mail')).windowId === main && await of(main) === 40, await of(main));
    return d;
  },
};

// Each in its own Chrome, some at the same time: they mostly wait.
main('Days that went wrong', async () => {
  const left = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cases);
  await Promise.all(Array.from({ length: Number(process.env.AT_ONCE) || 4 }, async () => {
    for (let name = left.shift(); name; name = left.shift()) await (await cases[name]()).close();
  }));
});
