// Less common hardware and windows: a laptop at 200% next to a monitor at 150%, an
// installed web app, and a computer with a single screen, following the steps the
// store reviewer is given in docs/STORE-LISTING.md.
//   node tests/e2e-devices.js    (headless: needs no display)
const http = require('http');
const { LAPTOP, DESK, check, wait, until, same, desk, main } = require('./harness.js');

async function mixedScales() {
  // Sizes in device pixels: 1440x900 and 2560x1440 as Chrome reports them.
  const d = await desk({ screens: [{ left: 0, top: 0, width: 2880, height: 1800, ratio: 2 }, { left: 2880, top: 0, width: 3840, height: 2160, ratio: 1.5 }] });
  try {
    const monitor = (await d.monitors.list())[1];
    const docs = await d.make('/docs', [monitor.left + 101, 77, 1203, 901]);
    const code = await d.make('/code', [monitor.left + 300, 100, 900, 700]);
    await d.move(code, { state: 'maximized' });
    await wait(1800);
    const now = async () => { const all = await d.windows(); return [docs, code].map(id => all.get(id)); };
    const home = await now();
    const close = (a, b) => a.every((w, i) => w.state === b[i].state && ['left', 'top', 'width', 'height'].every(side => Math.abs(w[side] - b[i][side]) <= 2));
    await d.monitors.unplug(monitor.left);
    await d.move(docs, { left: 20, top: 20, width: 900, height: 700 });
    await d.move(code, { state: 'normal' });
    await d.move(code, { left: 30, top: 30, width: 900, height: 700 });
    await d.settled(1);
    await wait(1200);
    await d.monitors.plug({ left: monitor.left, top: monitor.top, width: 3840, height: 2160, devicePixelRatio: 1.5 });
    const back = await until(now, windows => close(windows, home));
    check('screens with different scaling: every window is back within 2 pixels', close(back, home), { home, back });

    // On Windows the sizes need a word of explanation.
    await d.ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ platform: 'Windows' }) }));
    const panel = await d.openPage('sidepanel.html', 400, 800);
    await panel.reload();
    await panel.click('#tab-screens');
    const note = await panel.locator('#zoom-note').textContent({ timeout: 5000 }).catch(() => 'missing');
    check('on Windows the panel says that sizes are measured after the zoom', /\b(150|200)% zoom/.test(note), note);
  } finally { await d.close(); }
}

// Chrome does not reopen installed web apps when it starts: people open them by
// hand, and by then the other windows are already in place.
async function installedApp() {
  const server = http.createServer((req, res) => {
    const [type, body] = {
      '/manifest.json': ['application/manifest+json', JSON.stringify({ id: '/', name: 'Mail', start_url: '/', display: 'standalone', icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }] })],
      '/icon.svg': ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#4f46e5"/></svg>'],
    }[req.url] || ['text/html', '<!doctype html><title>Mail</title><link rel="manifest" href="/manifest.json">'];
    res.setHeader('content-type', type);
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const PLACE = [2300, 150, 900, 700];
  const ON_LAPTOP = [40, 40, 900, 700];
  let d = await desk();
  const windows = () => d.page.evaluate(u => chrome.windows.getAll({ populate: true, windowTypes: ['app'] }).then(ws => ws.filter(w => (w.tabs[0].url || w.tabs[0].pendingUrl) === u).map(w => ({ id: w.id, at: [w.left, w.top, w.width, w.height] }))), url);
  const at = async () => ((await windows())[0] || { at: [] }).at;
  const open = async () => { const cdp = await d.ctx.newCDPSession(d.ctx.pages()[0]); await cdp.send('PWA.launch', { manifestId: url }); return (await until(windows, list => list.length))[0].id; };
  const place = (id, [left, top, width, height]) => d.move(id, { left, top, width, height });
  const goHome = async (id) => { await d.monitors.unplug(DESK.left); await place(id, ON_LAPTOP); await d.settled(1); await wait(1300); };
  const startAtTheDesk = async () => { const { userData } = d; await d.ctx.close(); d = await desk({ profile: userData, args: ['--restore-last-session'] }); await d.settled(2); await wait(4000); };
  try {
    const page = await d.ctx.newPage();
    await page.goto(url);
    const cdp = await d.ctx.newCDPSession(page);
    await cdp.send('PWA.install', { manifestId: url, installUrlOrBundleUrl: url });
    await cdp.send('PWA.changeAppUserSettings', { manifestId: url, displayMode: 'standalone' });
    await page.close();
    let app = await open();
    await place(app, PLACE);
    await until(d.memory, m => m && m.current && Object.values(m.setups[m.current].places).some(p => p.left === PLACE[0]));
    await goHome(app);
    await d.monitors.plug(DESK);
    check('an installed web app goes back too', same(await until(at, b => same(b, PLACE)), PLACE), await at());
    await d.settled(2, s => s.done);
    await wait(1200);

    // ---- Closed on the laptop, opened by hand at the desk ----
    await goHome(app);
    await startAtTheDesk();
    check('Chrome does not reopen the app by itself', (await windows()).length === 0, await windows());
    await d.make('/other', [500, 200, 800, 600]);
    app = await open();
    check('opened by hand at the desk, it goes to its place at the desk', same(await until(at, b => same(b, PLACE)), PLACE), await at());
    const { done } = await until(d.screens, s => s.done && s.done.count);
    check('the popup says so and offers Undo', done && done.count >= 1, done);
    await d.ask({ action: 'undoPutBack' });
    check('Undo takes it back to where Chrome had opened it', same(await at(), ON_LAPTOP), await at());

    // ---- The same, for who wants to be asked ----
    await place(app, PLACE);
    await wait(1300);
    await d.ask({ action: 'setScreenMode', mode: 'ask' });
    await goHome(app);
    await startAtTheDesk();
    if ((await d.screens()).offer) await d.ask({ action: 'putBack' });
    await wait(1300);
    await open();
    const { offer } = await until(d.screens, s => s.offer);
    check('in Ask mode the icon offers to put the app in its place', offer && offer.count === 1 && same(await at(), ON_LAPTOP), { offer, at: await at() });
    await d.ask({ action: 'putBack' });
    check('and one click does it', same(await until(at, b => same(b, PLACE)), PLACE), await at());
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); server.close(); }
}

async function reviewerSteps() {
  let d = await desk({ screens: [LAPTOP] });
  const { web, userData } = d;
  try {
    const first = await d.make('/first', [80, 60, 900, 700]);
    const second = await d.make('/second', [1010, 60, 860, 700]);
    await wait(2500);
    await d.monitors.resize(0, 1280, 800);
    await d.move(first, { left: 300, top: 20, width: 700, height: 600 });
    await d.move(second, { left: 20, top: 90, width: 700, height: 600 });
    await wait(4000);
    await d.ctx.close();
    d = await desk({ profile: userData, screens: [LAPTOP], args: ['--restore-last-session'] });
    const find = path => d.page.evaluate(url => chrome.windows.getAll({ populate: true }).then(ws => ws.filter(w => w.tabs.some(t => (t.url || t.pendingUrl) === url)).map(w => [w.left, w.top, w.width, w.height])[0]), web.base + path);
    const back = await until(async () => [await find('/first'), await find('/second')], w => same(w, [[80, 60, 900, 700], [1010, 60, 860, 700]]), 10000);
    check('one screen: after another resolution and a restart, windows go back', same(back, [[80, 60, 900, 700], [1010, 60, 860, 700]]), back);
    const { done } = await until(d.screens, s => s.done);
    check('and the popup can say how many and offer Undo', done && done.count >= 2, done); // the first browser window counts too
  } finally { await d.close(); web.close(); }
}

main('Devices', () => Promise.all([mixedScales(), installedApp(), reviewerSteps()]));
