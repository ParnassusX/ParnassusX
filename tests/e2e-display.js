// What only a Chrome with a display can show, with real keys: a layout opened from the
// command line and from the address bar, the window in use, and the windows that Chrome did
// not reopen, brought back with Ctrl+Shift+T. Like e2e-permission.js it needs a window
// manager and xdotool:
//   xvfb-run -a -s "-screen 0 1400x900x24" sh -c "openbox & node tests/e2e-display.js"
const { spawn, spawnSync } = require('child_process');
const { check, wait, until, same, start, pages, temporaryFolder, main } = require('./harness.js');

const keys = (...list) => { for (const key of list) { spawnSync('xdotool', ['key', key]); spawnSync('sleep', ['0.15']); } };

main('With a display', async () => {
  const web = await pages();
  const profile = temporaryFolder('wlm-display-');
  const place = { left: 60, top: 60, width: 800, height: 600 };
  let b = await start({ profile, headed: true });
  const ask = message => b.send(page, message);
  const open = () => page.evaluate(base => chrome.tabs.query({}).then(ts => ts.map(t => t.url || t.pendingUrl).filter(u => u.startsWith(base)).map(u => u.slice(base.length)).sort()), web.base);
  const make = (path, at = place) => page.evaluate(o => chrome.windows.create(o).then(w => w.id), { url: web.base + path, ...at });
  const layout = path => ({ displays: [], windows: [{ ...place, tabs: [{ url: web.base + path, active: true }] }] });
  let page = await b.openPage('popup.html');
  try {
    await ask({ action: 'savePreset', presetName: 'From a script', layoutData: layout('/script') });
    await ask({ action: 'savePreset', presetName: 'Evening', layoutData: layout('/film') });

    // ---- The command line, as a shortcut on the desktop does ----
    const executable = process.env.CHROME_BIN || require('playwright').chromium.executablePath();
    spawn(executable, [`--user-data-dir=${profile}`, '--no-sandbox', `chrome-extension://${b.id}/open.html#${encodeURIComponent('From a script')}`], { stdio: 'ignore' });
    await until(open, now => now.includes('/script'), 15000);
    check('a command opens a layout in the Chrome that is running', (await open()).includes('/script'), await open());

    // ---- Typed in the address bar ----
    const mine = await make('/mine');
    await page.evaluate(id => chrome.windows.update(id, { focused: true }).then(() => {}), mine);
    await wait(1000);
    keys('ctrl+l'); spawnSync('xdotool', ['type', '--delay', '60', 'sash']); await wait(300); keys('space'); await wait(300);
    spawnSync('xdotool', ['type', '--delay', '60', 'eve']); await wait(500); keys('Return');
    await until(open, now => now.includes('/film'), 8000);
    check('"sash eve" in the address bar opens the layout', (await open()).includes('/film') && (await open()).includes('/mine'), await open());

    // ---- The window in use ----
    const other = await make('/other');
    const inUse = await make('/writing');
    await page.evaluate(id => chrome.windows.update(id, { focused: true }).then(() => {}), other);
    await wait(500);
    await page.evaluate(id => chrome.windows.update(id, { focused: true }).then(() => {}), inUse);
    await wait(800);
    await page.evaluate(() => chrome.storage.sync.set({ presetBehavior: 'close_all' }));
    await ask({ action: 'setShortcutSlot', index: 1, presetName: 'Evening' });
    await b.worker().evaluate(() => runShortcut(0).then(() => {}));
    await wait(800);
    check('a shortcut that closes the others keeps the window in front', same(await open(), ['/film', '/writing']), await open());
    await page.evaluate(() => chrome.storage.sync.remove('presetBehavior'));

    // ---- Chrome opened without the windows of the last time ----
    for (const [i, path] of ['/one', '/two'].entries()) await make(path, { ...place, left: 100 + 120 * i, top: 80 + 60 * i });
    await wait(2500);
    await b.ctx.close();
    b = await start({ profile, headed: true });
    page = await b.openPage('popup.html');
    const missing = await until(() => ask({ action: 'getScreens' }).then(s => s.missing), Boolean, 12000);
    check('Chrome started without them, and Sash says how many there were', missing && missing.count === 4, missing);
    check('the icon says that something is wrong', await page.evaluate(() => chrome.action.getBadgeText({})) === '!');
    await page.reload(); await wait(700);
    check('and the popup says what to do', /did not reopen/i.test(await page.locator('#screens-card').innerText()), await page.locator('#screens-card').innerText());
    await page.evaluate(() => chrome.windows.getAll({ windowTypes: ['normal'] }).then(([w]) => chrome.windows.update(w.id, { focused: true })).then(() => {}));
    await wait(800);
    const all = now => ['/one', '/two', '/film', '/writing'].every(path => now.includes(path));
    for (let i = 0; i < 7 && !all(await open()); i++) { keys('ctrl+shift+t'); await wait(1200); } // once for each window, and Chrome has pages of its own
    check('Ctrl+Shift+T brings them back', all(await open()), await open());
    await wait(2000);
    check('and the notice goes away', (await ask({ action: 'getScreens' })).missing === null && await page.evaluate(() => chrome.action.getBadgeText({})) !== '!');
    check('no error in any page', b.errors.length === 0, b.errors);
  } finally {
    await b.ctx.close();
    web.close();
  }
});
