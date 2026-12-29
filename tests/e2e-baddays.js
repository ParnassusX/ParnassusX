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
};

// Each in its own Chrome, some at the same time: they mostly wait.
main('Days that went wrong', async () => {
  const left = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cases);
  await Promise.all(Array.from({ length: Number(process.env.AT_ONCE) || 4 }, async () => {
    for (let name = left.shift(); name; name = left.shift()) await (await cases[name]()).close();
  }));
});
