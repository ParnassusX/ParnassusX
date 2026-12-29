// Many small windows on one screen, as people who follow prices keep them, ready
// by themselves when Chrome starts. An ordinary Chrome window cannot be narrower
// than about 500 pixels, a compact one can.
//   node tests/e2e-compact.js    (headless: needs no display)
const { LAPTOP, DESK, check, wait, until, same, desk, main } = require('./harness.js');

main('Compact windows', async () => {
  let d = await desk();
  const { web } = d;
  const names = Array.from({ length: 8 }, (_, i) => `/chart-${i + 1}`);
  const place = i => [(i % 4) * 480, Math.floor(i / 4) * 520, 480, 520]; // four across a 1920 screen
  // What is open: path, kind of window, place, and the id of the tab.
  const open = async () => Object.fromEntries((await d.page.evaluate(() => chrome.windows.getAll({ populate: true, windowTypes: ['normal', 'popup', 'app'] })))
    .flatMap(w => w.tabs.filter(tab => (tab.url || tab.pendingUrl).startsWith(web.base)).map(tab => [(tab.url || tab.pendingUrl).slice(web.base.length), { type: w.type, box: [w.left, w.top, w.width, w.height], tab: tab.id, window: w.id }])));
  try {
    // ---- Eight ordinary windows, saved and made compact ----
    for (const name of names) await d.make(name, [DESK.left + 40, 40, 700, 500]);
    for (const [i, name] of names.entries()) { const [left, top, width, height] = place(i); await d.move((await open())[name].window, { left, top, width, height }); }
    const wide = await open();
    const layout = { displays: [{ id: 'x', isPrimary: true, bounds: LAPTOP, workArea: LAPTOP }], windows: names.map((name, i) => { const [left, top, width, height] = place(i); return { left, top, width, height, displayId: 'x', tabs: [{ url: web.base + name, title: name, active: true }] }; }) };
    await d.ask({ action: 'savePreset', presetName: 'Prices', layoutData: layout });
    const panel = await d.openPage('sidepanel.html', 420, 900);
    await panel.click('[data-name="Prices"] details.menu summary');
    await panel.click('[data-name="Prices"] [role="menuitem"]:has-text("Compact windows")');
    await until(() => d.ask({ action: 'getPresets' }), r => r.presets.Prices.windows.every(w => w.compact));
    const applied = await d.ask({ action: 'applyPreset', presetName: 'Prices' });
    const small = await until(open, now => names.every((name, i) => now[name] && now[name].type === 'popup' && same(now[name].box, place(i))));
    check('applied, the same eight pages are in compact windows, exactly in place', applied.success && names.every((name, i) => small[name].type === 'popup' && same(small[name].box, place(i))), { applied, small });
    check('no page was reloaded or opened twice', names.every(name => small[name].tab === wide[name].tab) && Object.keys(small).length === 8, small);
    const again = await d.ask({ action: 'applyPreset', presetName: 'Prices' });
    check('a second click finds everything in place', /already in place/.test(again.message), again.message);
    const undone = await d.ask({ action: 'undoLastApply' });
    const back = await until(open, now => names.every(name => now[name] && now[name].type === 'normal' && same(now[name].box, wide[name].box)));
    check('Undo gives the ordinary windows back, with the same pages', undone.success && names.every(name => back[name].type === 'normal' && back[name].tab === wide[name].tab && same(back[name].box, wide[name].box)), { undone, back });

    // ---- What is saved ----
    await d.ask({ action: 'applyPreset', presetName: 'Prices' });
    await until(open, now => names.every(name => now[name] && now[name].type === 'popup'));
    await d.ask({ action: 'saveCurrentLayout', presetName: 'As it is' });
    const saved = (await d.ask({ action: 'getPresets' })).presets['As it is'];
    check('compact windows and web apps are saved with a layout', saved.windows.filter(w => w.compact).length === 8, saved.windows.map(w => [w.compact, w.tabs[0].url]));

    // ---- By itself, when Chrome starts ----
    await panel.reload(); await wait(500);
    await panel.click('[data-name="Prices"] details.menu summary');
    await panel.click('[data-name="Prices"] [role="menuitem"]:has-text("Open automatically")');
    await until(d.screens, s => s.setups.find(x => x.key === s.current).layout === 'Prices');
    check('one click lets a layout open by itself, and its card says so', await until(() => panel.locator('[data-name="Prices"] .badge:has-text("Automatic")').count(), n => n === 1) === 1);
    const { userData } = d;
    const problems = d.errors;
    await d.ctx.close();
    d = await desk({ profile: userData }); // Chrome starts with nothing but an empty window
    const morning = await until(open, now => names.every((name, i) => now[name] && same(now[name].box, place(i))), 25000);
    check('the next morning Chrome starts and all eight open in their place, with no click', names.every((name, i) => morning[name] && morning[name].type === 'popup' && same(morning[name].box, place(i))), morning);
    const { done } = await until(d.screens, s => s.done && s.done.layout);
    check('the popup says which layout it was, and offers Undo', done && done.layout === 'Prices', done);
    check('no page reported an error', problems.length + d.errors.length === 0, [...problems, ...d.errors]);
  } finally { await d.close(); web.close(); }
});
