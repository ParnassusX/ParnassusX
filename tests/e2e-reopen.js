// The windows that Chrome does not reopen, because they were closed one at a time or because
// it is not set to: Sash opens them from Chrome's own list, once each, in their places. The
// extension has the permission from the start here: Chrome's question is in e2e-permission.js.
//   node tests/e2e-reopen.js    (headless: needs no display. HEADED=1: real windows, one screen)
const { LAPTOP, DESK, check, wait, until, same, desk, extensionCopy, withClosedList, main } = require('./harness.js');

const MONITORS = process.env.HEADED !== '1';

// In the first seconds of a slow computer Chrome takes long to say which windows it has. What
// happens meanwhile must not pass for everyday work: the start is still to be looked at.
async function slowly() {
  const extension = extensionCopy({
    'background.js': text => `{ const until = Date.now() + 5000; const list = chrome.windows.getAll.bind(chrome.windows); chrome.windows.getAll = async (...what) => { if (Date.now() < until) await new Promise(r => setTimeout(r, 1200)); return list(...what); }; }\n${text}`,
  }, withClosedList());
  const first = await desk({ extension });
  const { base } = first.web;
  await first.page.evaluate(urls => Promise.all(urls.map((url, i) => chrome.windows.create({ url, left: 20 + 90 * i, top: 30, width: 560, height: 400 }))).then(() => {}), ['/mail', '/docs', '/news'].map(path => base + path));
  await wait(7000);
  for (const path of ['/mail', '/docs']) { await first.page.evaluate(async (url) => { const [tab] = await chrome.tabs.query({ url }); await chrome.windows.remove(tab.windowId); }, base + path); await wait(1300); }
  await first.ctx.close();
  const then = await desk({ extension, profile: first.userData, args: ['--restore-last-session'] });
  const gone = await until(() => then.ask({ action: 'getScreens' }).then(s => s.missing), Boolean, 15000);
  check('on a slow computer too, the missing ones are missed', Boolean(gone) && gone.count === 2, gone);
  await then.close(); first.web.close();
}

main('Windows opened again', async () => {
  await slowly();
  const extension = withClosedList();
  let d = await desk({ extension });
  const { userData } = d;
  const base = d.web.base;
  const PLACES = MONITORS
    ? { '/mail': [DESK.left + 40, 30, 900, 700], '/docs': [DESK.left + 980, 30, 900, 700], '/news': [DESK.left + 40, 760, 900, 600], '/chat': [30, 40, 800, 600], '/last': [860, 40, 900, 800] }
    : { '/mail': [20, 30, 560, 400], '/docs': [120, 90, 560, 400], '/news': [220, 150, 560, 400], '/chat': [320, 210, 560, 400], '/last': [420, 270, 560, 400] };
  const TABS = { '/docs': ['/docs', '/docs/two', '/docs/three'] };
  // { '/mail': { id, box, tabs } } by the first page. Chrome's own empty windows are left out.
  const open = () => d.page.evaluate(b => chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }).then(all => all.map(w => ({ id: w.id, box: [w.left, w.top, w.width, w.height], tabs: w.tabs.map(t => t.url || t.pendingUrl).filter(u => u.startsWith(b)).map(u => u.slice(b.length)) })).filter(w => w.tabs.length)), base);
  const names = all => all.map(({ tabs }) => tabs[0]).sort();
  const atHome = ({ box, tabs }) => box.every((side, i) => Math.abs(side - PLACES[tabs[0]][i]) <= (MONITORS ? 0 : 8)) && same(tabs, TABS[tabs[0]] || [tabs[0]]);
  const inPlace = all => all.length === 5 && all.every(atHome);
  const asRead = all => Object.fromEntries(all.map(({ box, tabs }) => [tabs.join(' '), box]));
  const missing = () => d.ask({ action: 'getScreens' }).then(s => s.missing);
  const closeOne = async (...paths) => { for (const path of paths) { const { id } = (await open()).find(w => w.tabs[0] === path); await d.page.evaluate(i => chrome.windows.remove(i), id); await wait(1300); } };
  const again = async ({ restores = true, screens } = {}) => {
    await d.ctx.close();
    d = await desk({ extension, profile: userData, args: restores ? ['--restore-last-session'] : [], ...(screens ? { screens } : {}) });
    Object.assign(d.web, { base });
  };
  const web = d.web;
  try {
    for (const [path, [left, top, width, height]] of Object.entries(PLACES)) {
      await d.page.evaluate(([url, place]) => chrome.windows.create({ url, ...place }).then(() => {}), [(TABS[path] || [path]).map(p => base + p), { left, top, width, height }]);
    }
    await wait(2500);
    for (const { box, tabs } of await open()) PLACES[tabs[0]] = box; // real windows have frames

    // ---- Closed one at a time, Chrome with the last ----
    await closeOne('/mail', '/docs', '/news', '/chat');
    await again();
    const gone = await until(missing, Boolean, 12000);
    check('Chrome reopens the last one only, and the others are missed', same(names(await open()), ['/last']) && gone && gone.count === 4 && gone.some === true, { open: names(await open()), gone });
    check('the icon says so', await d.badge() === '!', await d.badge());
    await d.page.reload(); await wait(800);
    check('and the popup how many', /did not reopen 4 windows/i.test(await d.page.locator('#screens-card').innerText()), await d.page.locator('#screens-card').innerText());
    await d.page.locator('#screens-actions .btn-primary').click();
    await until(open, all => all.length === 5, 12000);
    await wait(1500);
    check('one click opens them, each once, with their tabs, where they were', inPlace(await open()), asRead(await open()));
    check('the notice is gone and the icon says it is done', await missing() === null && await d.badge() === '✓', { missing: await missing(), badge: await d.badge() });
    check('the popup offers to do it every time', /every time/.test(await d.page.locator('#screens-card').innerText()), await d.page.locator('#screens-card').innerText());
    const nothing = await d.ask({ action: 'reopen' });
    check('asked again, there is nothing to open', nothing.success === false && (await open()).length === 5, nothing);

    // ---- By itself, on other screens ----
    await d.page.locator('#screens-actions .btn').click(); await wait(500);
    check('the choice is kept', same((await d.ask({ action: 'getScreens' })).reopen, { allowed: true, always: true }), (await d.ask({ action: 'getScreens' })).reopen);
    await closeOne('/last', '/news', '/docs', '/mail');
    await again({ screens: MONITORS ? [LAPTOP] : undefined });
    await until(open, all => all.length === 5, 15000); await wait(2500);
    check('the next time nobody has to click', same(names(await open()), Object.keys(PLACES).sort()) && await missing() === null, names(await open()));
    if (MONITORS) {
      await d.monitors.plug(DESK);
      await d.settled(2, s => s.done); await wait(2500);
      check('and with the monitor every one goes to its place there', inPlace(await open()), asRead(await open()));
    }

    // ---- Closed all together, by a Chrome that opens nothing ----
    await wait(1200);
    await again({ restores: false });
    await until(open, all => all.length === 5, 15000); await wait(2500);
    check('not even that setting of Chrome is needed', inPlace(await open()), asRead(await open()));

    // ---- Closed on purpose ----
    await closeOne('/news', '/chat');
    await again();
    await until(open, all => all.length >= 3, 12000); await wait(5000);
    check('what was closed on purpose stays closed', same(names(await open()), ['/docs', '/last', '/mail']) && await missing() === null, names(await open()));

    // ---- With a layout that opens here by itself ----
    const displays = await d.page.evaluate(() => chrome.system.display.getInfo());
    const at = (path) => { const [left, top, width, height] = PLACES[path]; return { left, top, width, height, displayId: displays.find(({ bounds: b }) => left >= b.left && left < b.left + b.width).id, tabs: [{ url: base + path, title: '', active: true }] }; };
    await d.ask({ action: 'savePreset', presetName: 'Day', layoutData: { displays, windows: ['/mail', '/docs', '/chat'].map(at) } });
    await d.ask({ action: 'setSetupAction', key: (await d.settled(MONITORS ? 2 : 1)).current, then: 'layout', layout: 'Day' });
    await closeOne('/docs', '/mail');
    await again();
    await until(open, all => all.length >= 4, 15000); await wait(4000);
    const day = await open();
    check('what was open comes back, the layout adds only what is missing', same(names(day), ['/chat', '/docs', '/last', '/mail']) && day.every(atHome), asRead(day));

    // ---- Turned off ----
    await d.ask({ action: 'setReopen', always: false });
    check('it can be turned off', (await d.ask({ action: 'getScreens' })).reopen.always === false);
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.ctx.close(); web.close(); }
});
