// Less common hardware and windows: a laptop at 200% next to a monitor at 150%,
// and a window of the kind installed web apps use.
//   node tests/e2e-devices.js    (headless: needs no display)
const http = require('http');
const { DESK, check, wait, until, same, desk, main } = require('./harness.js');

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

main('Devices', () => Promise.all([mixedScales(), appWindow()]));
