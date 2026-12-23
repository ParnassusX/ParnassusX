// Less common hardware and windows: a laptop at 200% next to a monitor at 150%, a
// window of the kind installed web apps use, and a computer with a single screen,
// following the steps the store reviewer is given in docs/STORE-LISTING.md.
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
  } finally { await d.close(); }
}

async function appWindow() {
  const app = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<title>App</title>'); });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${app.address().port}/`;
  const d = await desk({ args: [`--app=${url}`] });
  try {
    const find = () => d.page.evaluate(u => chrome.windows.getAll({ populate: true, windowTypes: ['app'] }).then(ws => ws.filter(w => w.tabs[0].url === u).map(w => ({ id: w.id, at: [w.left, w.top, w.width, w.height] }))[0]), url);
    const { id } = await until(find, Boolean);
    await d.move(id, { left: 2300, top: 150, width: 900, height: 700 });
    await until(d.memory, m => m && m.current && Object.values(m.setups[m.current].places).some(p => p.left === 2300));
    await d.monitors.unplug(DESK.left);
    await d.move(id, { left: 40, top: 40, width: 900, height: 700 });
    await d.settled(1);
    await wait(1200);
    await d.monitors.plug(DESK);
    const { at } = await until(find, w => w.at[0] === 2300);
    check('a web app window goes back too', same(at, [2300, 150, 900, 700]), at);
  } finally { await d.close(); app.close(); }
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

main('Devices', () => Promise.all([mixedScales(), appWindow(), reviewerSteps()]));
