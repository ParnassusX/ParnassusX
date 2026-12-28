// Closing Chrome and opening it again, here or at another desk: the case in which
// the operating system gives up. A real restart of the browser, every window
// closed while Chrome keeps running, another resolution, and the memory off.
//   node tests/e2e-restart.js    (headless: needs no display)
const { LAPTOP, DESK, check, wait, until, same, desk, main } = require('./harness.js');

main('Closed and opened again', async () => {
  let d = await desk();
  try {
    const { move, make, monitors, memory, screens, settled, ask, web } = d;
    const docs = await make('/docs', [2100, 120, 1100, 850]);
    await until(memory, m => m && m.current && Object.values(m.setups[m.current].places).some(p => p.left === 2100));
    const deskKey = (await screens()).current;
    await ask({ action: 'renameSetup', key: deskKey, name: 'Home desk' });
    await ask({ action: 'savePreset', presetName: 'Office', layoutData: { displays: [], windows: [{ left: 2400, top: 120, width: 1000, height: 800, tabs: [{ url: web.base + '/board', active: true }] }] } });

    // ---- Closed on the sofa, started again, back at the desk ----
    // As Windows 11 does it: windows of a screen that goes away are minimized.
    const report = await make('/report', [3400, 200, 1000, 900]);
    await move(docs, { left: 2200, top: 160, width: 1100, height: 850 });
    await until(memory, m => { const places = Object.values(m.setups[deskKey].places); return places.some(p => p.left === 2200) && places.some(p => p.left === 3400); });
    await wait(300);
    await monitors.unplug(DESK.left);
    await move(docs, { left: 40, top: 40, width: 800, height: 600 });
    await move(report, { state: 'minimized' });
    await settled(1);
    await wait(1300);
    check('a window the system minimized is not opened on the laptop', (await d.windows()).get(report).state === 'minimized');
    const { userData } = d;
    await d.ctx.close();
    d = await desk({ profile: userData, screens: [LAPTOP], args: ['--restore-last-session'] });
    const find = async path => (await d.page.evaluate(url => chrome.windows.getAll({ populate: true }).then(ws => ws.filter(w => w.tabs.some(t => (t.url || t.pendingUrl) === url)).map(w => w.id)), web.base + path))[0];
    const docsAgain = await until(() => find('/docs'), Boolean);
    const reportAgain = await until(() => find('/report'), Boolean);
    check('Chrome gives the window a new id, so it must be recognised by what it shows', docsAgain && docsAgain !== docs, { before: docs, after: docsAgain });
    await until(d.screens, s => s.current && s.setups[0].screens.length === 1);
    await wait(3200);
    await d.monitors.plug(DESK);
    const again = await until(() => d.box(docsAgain), b => same(b, [2200, 160, 1100, 850]), 9000);
    check('after a restart it still goes back to its place at the desk', same(again, [2200, 160, 1100, 850]), again);
    const reportNow = async () => { const w = (await d.windows()).get(reportAgain); return [w.left, w.top, w.state]; };
    check('and the one the system had minimized is open again, in its place', same(await until(reportNow, r => same(r, [3400, 200, 'normal'])), [3400, 200, 'normal']), await reportNow());

    // ---- Closed on the sofa, started at the desk the next morning ----
    await d.settled(2, s => s.done);
    await wait(1200);
    await d.monitors.unplug(DESK.left);
    await d.move(docsAgain, { left: 60, top: 50, width: 800, height: 600 });
    await d.move(reportAgain, { state: 'minimized' });
    await d.settled(1);
    await wait(1300);
    await d.ctx.close();
    d = await desk({ profile: userData, args: ['--restore-last-session'] });
    let morning = await until(() => find('/docs'), Boolean);
    const morningReport = await until(() => find('/report'), Boolean);
    const placed = await until(() => d.box(morning), b => same(b, [2200, 160, 1100, 850]), 9000);
    check('started at the desk, windows closed on the laptop are at the desk', same(placed, [2200, 160, 1100, 850]), placed);
    check('including the minimized one', (await until(async () => (await d.windows()).get(morningReport), w => w.left === 3400 && w.state === 'normal')).left === 3400);
    check('names survive a restart', (await d.screens()).setups.some(s => s.title === 'Home desk'));

    // ---- Every window closed, Chrome still running, opened again at the desk ----
    // On a Mac this is what closing the windows does. The page that drives this
    // test stays open, as a web app would.
    await d.settled(2, s => s.done);
    await wait(1200);
    await d.monitors.unplug(DESK.left);
    await d.move(morning, { left: 60, top: 50, width: 800, height: 600 });
    await d.settled(1);
    await wait(1300);
    await d.closeAll();
    await d.monitors.plug(DESK);
    await until(d.screens, s => s.setups[0].screens.length === 2);
    await wait(2500);
    const openDocs = bounds => d.page.evaluate(options => chrome.windows.create(options).then(w => w.id), { url: web.base + '/docs', ...bounds });
    const reopened = await openDocs({ left: 60, top: 50, width: 800, height: 600 });
    // Some versions of Chrome bring the last tabs back into the new window. If it
    // then shows both the docs and the report, the place of either is right.
    const places = { '/docs': [2200, 160, 1100, 850], '/report': [3400, 200, 1000, 900] };
    const shows = () => d.page.evaluate(id => chrome.tabs.query({ windowId: id }).then(ts => ts.map(t => new URL(t.url || t.pendingUrl).pathname)), reopened);
    const atHome = async () => { const box = await d.box(reopened); return (await shows()).some(page => same(box, places[page])); };
    check('opened again without a restart of Chrome, the window is at the desk', await until(atHome, Boolean, 9000), { at: await d.box(reopened), shows: await shows() });
    check('and the popup offers Undo', ((await until(d.screens, s => s.done)).done || {}).count === 1, (await d.screens()).done);
    const fresh = await openDocs({ left: 100, top: 100, width: 700, height: 500 });
    await wait(3500);
    check('a window opened while others are open stays where the user opens it', same(await d.box(fresh), [100, 100, 700, 500]), await d.box(fresh));
    // With a layout linked to these screens: it opens when they connect, not
    // every time the user closes everything and opens a window again.
    await d.ask({ action: 'setSetupAction', key: deskKey, then: 'layout', layout: 'Office' });
    await d.closeAll();
    morning = await openDocs({ left: 60, top: 50, width: 800, height: 600 });
    const inPlace = await until(() => d.box(morning), b => b[0] !== 60, 9000);
    await wait(1500);
    const pagesNow = await d.page.evaluate(() => chrome.tabs.query({ windowType: 'normal' }).then(ts => ts.map(t => t.url)));
    check('opening Chrome again puts the window back without opening the linked layout', inPlace[0] !== 60 && !pagesNow.includes(web.base + '/board'), { inPlace, pagesNow });
    await d.ask({ action: 'setSetupAction', key: deskKey, then: 'restore' });

    // ---- One screen, another resolution: how to try it without a monitor ----
    await d.settled(2, s => s.done);
    await wait(1200);
    await d.monitors.unplug(DESK.left);
    await d.settled(1);
    await wait(1200);
    await d.move(morning, { left: 1000, top: 200, width: 800, height: 700 });
    await until(d.memory, m => Object.values(m.setups[m.current].places).some(p => p.left === 1000));
    await d.monitors.resize(0, 1280, 800);
    await d.move(morning, { left: 100, top: 50, width: 800, height: 700 });
    await until(d.screens, s => s.setups[0].screens[0].width === 1280);
    await wait(1200);
    await d.monitors.resize(0, 1920, 1080);
    const sharp = await until(() => d.box(morning), b => same(b, [1000, 200, 800, 700]), 9000);
    check('changing the resolution and back works like unplugging a monitor', same(sharp, [1000, 200, 800, 700]), sharp);
    await wait(1200);

    // ---- Switched off ----
    await d.ask({ action: 'setScreenMode', mode: 'off' });
    const frozen = JSON.stringify((await d.memory()).setups);
    await d.move(morning, { left: 400, top: 400 });
    await wait(1500);
    check('switched off, nothing more is recorded', JSON.stringify((await d.memory()).setups) === frozen);
    check('no page reported an error', d.errors.length === 0, d.errors);
    web.close();
  } finally { await d.close(); }
});
