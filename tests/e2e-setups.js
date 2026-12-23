// The rest of the screen memory: asking first, keeping things as they are,
// windows out of sight, layouts linked to screens, names, forgetting, and a real
// restart of the browser.
//   node tests/e2e-setups.js    (headless: needs no display)
const { LAPTOP, DESK, check, wait, until, same, desk, main } = require('./harness.js');

main('Sets of screens', async () => {
  let d = await desk();
  try {
    const { move, make, box, monitors, memory, screens, settled, ask, badge, web, page } = d;
    const docs = await make('/docs', [2000, 100, 1200, 900]);
    const chat = await make('/chat', [3800, 900, 500, 450], 'popup');
    await make('/mail', [100, 80, 1000, 700]);
    await until(memory, m => m && m.current && Object.values(m.setups[m.current].places).filter(p => p.left >= 1920).length === 2);
    const deskKey = (await screens()).current;

    // ---- Ask first ----
    await ask({ action: 'setScreenMode', mode: 'ask' });
    const leave = async () => {
      await monitors.unplug(DESK.left);
      await move(docs, { left: 60, top: 40, width: 900, height: 800 });
      await move(chat, { left: 700, top: 300, width: 500, height: 450 });
      await settled(1);
    };
    await leave();
    await monitors.plug(DESK);
    const { offer } = await settled(2, s => s.offer);
    check('in Ask mode nothing moves and the offer counts the windows', offer && offer.count === 2 && same(await box(docs), [60, 40, 900, 800]), { offer, docs: await box(docs) });
    check('the icon shows how many windows can go back', (await badge()) === '2', await badge());
    // The user ignores it and keeps working: the good places must survive.
    await move(docs, { left: 300, top: 60, width: 900, height: 800 });
    await wait(1300);
    const accepted = await ask({ action: 'putBack' });
    check('one click puts them back, even after more moves', accepted.success && same(await box(docs), [2000, 100, 1200, 900]) && same(await box(chat), [3800, 900, 500, 450]), { accepted, docs: await box(docs) });
    check('the icon is clean again', (await badge()) === '');

    // ---- Keep as is ----
    await wait(1100);
    await leave();
    await monitors.plug(DESK);
    await settled(2, s => s.offer);
    await move(docs, { left: 2500, top: 200, width: 900, height: 800 });
    await ask({ action: 'keepAsIs' });
    check('"Keep as is" remembers the way the windows are now', Object.values((await memory()).setups[deskKey].places).some(p => p.left === 2500));
    check('and the offer is gone', (await screens()).offer === null && (await badge()) === '');

    // ---- A window out of sight ----
    await ask({ action: 'setScreenMode', mode: 'auto' });
    await monitors.plug({ left: 1920, top: 1440, width: 1280, height: 1024 });
    await settled(3);
    const lost = await make('/lost', [2100, 1600, 800, 600]);
    await wait(1200);
    await monitors.unplug(1920, 1440);
    const found = await until(() => box(lost), b => b[1] + b[3] <= 1080);
    check('a window left out of sight is brought onto the main screen', found[0] >= 0 && found[1] >= 0 && found[1] + found[3] <= 1080, found);
    await settled(2);

    // ---- A layout linked to a set of screens ----
    await ask({ action: 'savePreset', presetName: 'Desk work', layoutData: {
      displays: [{ id: 'x', isPrimary: true, bounds: LAPTOP }, { id: 'y', isPrimary: false, bounds: DESK }],
      windows: [{ left: 2400, top: 120, width: 1000, height: 800, displayId: 'y', tabs: [{ url: web.base + '/board', active: true }] },
        { left: 50, top: 50, width: 900, height: 700, displayId: 'x', tabs: [{ url: web.base + '/mail', active: true }] }] } });
    await ask({ action: 'setSetupAction', key: deskKey, then: 'layout', layout: 'Desk work' });
    await leave();
    await monitors.plug(DESK);
    await until(screens, s => s.done && s.done.layout, 12000);
    const tabs = () => page.evaluate(base => chrome.tabs.query({}).then(ts => ts.filter(t => t.url.startsWith(base)).map(t => ({ path: t.url.slice(base.length), windowId: t.windowId }))), web.base);
    const now = await tabs();
    check('the linked layout opens by itself when its screens connect', now.some(t => t.path === '/board'), now);
    check('a page that was already open is moved, not opened twice', now.filter(t => t.path === '/mail').length === 1, now);
    check('the layout has the last word on positions', same(await box(now.find(t => t.path === '/mail').windowId), [50, 50, 900, 700]));
    await ask({ action: 'renamePreset', presetName: 'Desk work', newName: 'Office' });
    check('renaming a layout keeps the link', (await screens()).setups.find(s => s.key === deskKey).layout === 'Office');
    await ask({ action: 'undoPutBack' });
    check('undo also closes what the layout opened', !(await tabs()).some(t => t.path === '/board'), await tabs());

    // ---- Names and forgetting ----
    await ask({ action: 'renameSetup', key: deskKey, name: 'Home desk' });
    check('a set of screens can be named', (await screens()).setups.find(s => s.key === deskKey).title === 'Home desk');
    const other = (await screens()).setups.find(s => s.key !== deskKey).key;
    await ask({ action: 'forgetSetup', key: other });
    check('a set of screens can be forgotten', !(await screens()).setups.some(s => s.key === other));
    await ask({ action: 'undoForgetSetup' });
    check('and forgetting can be undone', (await screens()).setups.some(s => s.key === other));
    await ask({ action: 'setSetupAction', key: deskKey, then: 'restore' });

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
    const morning = await until(() => find('/docs'), Boolean);
    const morningReport = await until(() => find('/report'), Boolean);
    const placed = await until(() => d.box(morning), b => same(b, [2200, 160, 1100, 850]), 9000);
    check('started at the desk, windows closed on the laptop are at the desk', same(placed, [2200, 160, 1100, 850]), placed);
    check('including the minimized one', (await until(async () => (await d.windows()).get(morningReport), w => w.left === 3400 && w.state === 'normal')).left === 3400);
    check('names survive a restart', (await d.screens()).setups.some(s => s.title === 'Home desk'));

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
