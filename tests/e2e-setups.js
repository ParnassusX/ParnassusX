// The rest of the screen memory: asking first, keeping things as they are, doing
// nothing, windows out of sight, layouts linked to screens, names, forgetting.
//   node tests/e2e-setups.js    (headless: needs no display)
const { LAPTOP, DESK, check, wait, until, same, desk, main } = require('./harness.js');

main('Sets of screens', async () => {
  const d = await desk();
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
    check('the icon says that it is done', (await badge()) === '✓');

    // ---- Ask first also holds for a window that was minimized at that moment ----
    await wait(1100);
    await leave();
    await move(docs, { state: 'minimized' });
    await wait(1300);
    await monitors.plug(DESK);
    await settled(2, s => s.offer);
    await move(docs, { state: 'normal' });
    const joined = await until(screens, s => s.offer && s.offer.count === 2);
    check('in Ask mode a window opened later joins the offer instead of moving', joined.offer.count === 2 && (await box(docs))[0] === 60 && (await badge()) === '2', { offer: joined.offer, docs: await box(docs), badge: await badge() });
    await ask({ action: 'putBack' });
    check('and goes back with the same click', same(await box(docs), [2000, 100, 1200, 900]) && same(await box(chat), [3800, 900, 500, 450]), { docs: await box(docs), chat: await box(chat) });

    // ---- Keep as is ----
    await wait(1100);
    await leave();
    await monitors.plug(DESK);
    await settled(2, s => s.offer);
    await move(docs, { left: 2500, top: 200, width: 900, height: 800 });
    await ask({ action: 'keepAsIs' });
    check('"Keep as is" remembers the way the windows are now', Object.values((await memory()).setups[deskKey].places).some(p => p.left === 2500));
    check('and the offer is gone', (await screens()).offer === null && (await badge()) === '');

    // The places from before are not lost: Undo is in the popup and in the Screens tab.
    const panel = await d.openPage('sidepanel.html', 400, 800);
    await panel.click('#tab-screens');
    await until(() => panel.locator('#screen-offer button:has-text("Undo")').count(), n => n === 1);
    await panel.locator('#screen-offer button:has-text("Undo")').click();
    await until(screens, s => s.offer);
    await wait(1500);
    check('Undo in the Screens tab brings the offer back, with the places from before', (await screens()).offer.count === 2 && Object.values((await memory()).setups[deskKey].places).some(p => p.left === 2000), (await screens()).offer);
    await panel.locator('#screen-offer button:has-text("Put back")').click();
    await until(() => box(docs), at => same(at, [2000, 100, 1200, 900]));
    check('Put back works from there too', same(await box(docs), [2000, 100, 1200, 900]), await box(docs));
    await until(() => panel.locator('#screen-offer button:has-text("Undo")').count(), n => n === 1);
    check('and can be undone from there', /Back in place: 2 windows/.test(await panel.locator('#screen-offer').innerText()), await panel.locator('#screen-offer').innerText());
    await panel.close();
    await move(docs, { left: 2500, top: 200, width: 900, height: 800 });
    await wait(1500);

    // ---- Do nothing on these screens ----
    await ask({ action: 'setScreenMode', mode: 'auto' });
    await ask({ action: 'setSetupAction', key: deskKey, then: 'nothing' });
    await leave();
    await move(docs, { state: 'minimized' });
    await wait(1300);
    await monitors.plug(DESK);
    await settled(2);
    await wait(1300);
    await move(docs, { state: 'normal' });
    await wait(2200);
    check('where the user wants nothing to happen, nothing moves, not even later', same(await box(docs), [60, 40, 900, 800]) && same(await box(chat), [700, 300, 500, 450]), { docs: await box(docs), chat: await box(chat) });
    await ask({ action: 'setSetupAction', key: deskKey, then: 'restore' });
    await move(docs, { left: 2500, top: 200, width: 900, height: 800 });
    await wait(1300);

    // ---- A window out of sight ----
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
    const list = await d.openPage('sidepanel.html', 400, 800);
    await list.click('#tab-screens');
    await until(() => list.locator('#screen-offer:has-text("Forgot") button').count(), n => n === 1);
    await list.locator('#screen-offer button').click();
    await until(screens, s => s.setups.some(x => x.key === other));
    check('and forgetting can be undone, not only for a few seconds', (await screens()).setups.some(s => s.key === other));
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); }
});
