// The promise of the extension, in real Chrome with simulated monitors: unplug
// the desk monitor, let the "system" squeeze every window onto the laptop, plug
// it in again, and every window must be exactly where it was.
//   node tests/e2e-screens.js    (headless: needs no display)
const { DESK, check, wait, until, same, desk, main } = require('./harness.js');

main('Put back', async () => {
  const d = await desk();
  try {
    const { move, make, box, monitors, memory, screens, settled, ask } = d;
    const mail = await make('/mail', [100, 80, 1000, 700]);
    const docs = await make('/docs', [2000, 100, 1200, 900]);
    const code = await make('/code', [2300, 200, 1400, 900]);
    const chat = await make('/chat', [3800, 900, 500, 450], 'popup'); // like an installed web app
    await move(code, { state: 'maximized' });
    const first = await until(memory, m => m && Object.values(m.setups)[0] && Object.values(m.setups[m.current].places).filter(p => p.left >= 1920).length === 3 && Object.values(m.setups[m.current].places).some(p => p.state === 'maximized'));
    await wait(300);
    check('the arrangement is remembered without asking for anything', Object.keys(first.setups).length === 1 && Object.keys(first.setups[first.current].places).length >= 4, first.setups);
    check('no address is written to the disk', !/127\.0\.0\.1|\/mail|\/docs/.test(JSON.stringify(first)));

    const places = async () => ({ mail: await box(mail), docs: await box(docs), chat: await box(chat) });
    const home = { mail: [100, 80, 1000, 700], docs: [2000, 100, 1200, 900], chat: [3800, 900, 500, 450] };
    const codeNow = async () => { const w = (await d.windows()).get(code); return [w.state, w.left]; };

    // ---- Unplug, then plug in again while the worker sleeps ----
    await monitors.unplug(DESK.left);
    await move(docs, { left: 60, top: 40, width: 1200, height: 900 }); // what Windows and macOS do
    await move(code, { state: 'normal' });
    await move(code, { left: 10, top: 10, width: 1500, height: 900 });
    await move(chat, { left: 700, top: 300, width: 500, height: 450 });
    await settled(1);
    const both = await memory();
    check('unplugging does not overwrite what is remembered for the desk', Object.values(both.setups[first.current].places).some(p => p.left === 2000) && Object.keys(both.setups).length === 2);
    await wait(1100);
    check('the worker is asleep before the monitor returns', (await d.putWorkerToSleep()) === 0);
    await monitors.plug(DESK);
    const back = await until(places, p => same(p, home));
    check('every window is back to the pixel, with no click', same(back, home), back);
    check('the maximized window is maximized on the desk monitor again', same(await until(codeNow, c => same(c, ['maximized', 1920])), ['maximized', 1920]), await codeNow());

    // ---- Undo ----
    const { done } = await until(screens, s => s.done);
    check('the put-back is reported with its number of windows', done && done.count === 3, done);
    const undone = await ask({ action: 'undoPutBack' });
    check('undo takes every window to where it was a moment ago', undone.success && same(await box(docs), [60, 40, 1200, 900]), await places());
    check('undo cannot run twice', (await ask({ action: 'undoPutBack' })).success === false);

    // ---- The user's own changes are what is remembered next time ----
    await move(docs, { left: 2100, top: 300, width: 900, height: 800 });
    await until(memory, m => Object.values(m.setups[first.current].places).some(p => p.left === 2100));
    await monitors.unplug(DESK.left);
    await move(docs, { left: 60, top: 40, width: 900, height: 800 });
    await settled(1);
    await monitors.plug(DESK);
    const latest = await until(() => box(docs), b => same(b, [2100, 300, 900, 800]));
    check('the latest arrangement counts, not the first one', same(latest, [2100, 300, 900, 800]), latest);
    await settled(2, s => s.done);
    await wait(1100);

    // ---- A monitor that blinks (DisplayPort sleep) ----
    await monitors.unplug(DESK.left);
    await move(docs, { left: 5, top: 5, width: 900, height: 800 });
    await wait(300);
    await monitors.plug(DESK);
    const blink = await until(() => box(docs), b => same(b, [2100, 300, 900, 800]));
    check('a monitor that blinks off and on does not scatter the windows', same(blink, [2100, 300, 900, 800]), blink);
    await wait(3600);

    // ---- A minimized window is left alone, and finds its place when opened ----
    await monitors.unplug(DESK.left);
    await move(docs, { left: 5, top: 5, width: 900, height: 800 });
    await settled(1);
    await move(docs, { state: 'minimized' });
    await wait(1400);
    await monitors.plug(DESK);
    await settled(2);
    await wait(1200);
    check('a minimized window stays minimized', (await d.windows()).get(docs).state === 'minimized');
    await move(docs, { state: 'normal', focused: true });
    const opened = await until(() => box(docs), b => same(b, [2100, 300, 900, 800]));
    check('and goes to its place when the user opens it', same(opened, [2100, 300, 900, 800]), opened);
    await wait(1200);

    // ---- Plugging in a projector in the middle of a presentation ----
    await monitors.unplug(DESK.left);
    await move(docs, { left: 5, top: 5, width: 900, height: 800 });
    await settled(1);
    await move(docs, { state: 'fullscreen' });
    await monitors.plug(DESK);
    await settled(2);
    await wait(3000);
    check('a full-screen window stays full screen when a monitor is connected', (await d.windows()).get(docs).state === 'fullscreen', (await d.windows()).get(docs).state);
    await move(docs, { state: 'normal' });
    const presented = await until(() => box(docs), b => same(b, [2100, 300, 900, 800]));
    check('and goes to its place when it leaves full screen', same(presented, [2100, 300, 900, 800]), presented);
    await wait(1200);

    // ---- The user is faster than the checks ----
    await ask({ action: 'savePreset', presetName: 'Mine', layoutData: { displays: [], windows: [{ left: 700, top: 90, width: 800, height: 600, tabs: [{ url: d.web.base + '/docs', active: true }] }] } });
    await monitors.unplug(DESK.left);
    await move(docs, { left: 5, top: 5, width: 900, height: 800 });
    await settled(1);
    await monitors.plug(DESK);
    await until(() => box(docs), b => same(b, [2100, 300, 900, 800]));
    await ask({ action: 'applyPreset', presetName: 'Mine' });
    await wait(2600);
    check('a layout applied right after docking is not undone by the put-back', same(await box(docs), [700, 90, 800, 600]), await box(docs));
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); }
});
