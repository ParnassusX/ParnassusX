// Chrome's own questions, answered with the keyboard. To open again the windows that it has
// not reopened; and to turn on "other programs", with the restart of the extension after it,
// and the list. It needs a screen, a window manager and xdotool, so it is not among the tests
// that run everywhere:
//   xvfb-run -a -s "-screen 0 1400x900x24" sh -c "openbox & node tests/e2e-permission.js"
const { spawnSync } = require('child_process');
const { check, wait, until, same, start, pages, REPO, extensionCopy, temporaryFolder, main } = require('./harness.js');
const { standIn, OFFERED } = require('./fake/programs.js');

const sayYes = async () => { await wait(1200); spawnSync('xdotool', ['key', 'Tab']); await wait(300); spawnSync('xdotool', ['key', 'Return']); };

async function closedWindows() {
  const web = await pages();
  const profile = temporaryFolder('wlm-reopen-');
  const ONE_SCREEN = ['--window-size=700,700', '--window-position=0,0'];
  let b = await start({ profile, headed: true, args: ONE_SCREEN });
  try {
    let page = await b.openPage('popup.html', 400, 700);
    const open = () => page.evaluate(base => chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }).then(all => all.flatMap(w => w.tabs.map(t => t.url || t.pendingUrl)).filter(url => url.startsWith(base)).map(url => url.slice(base.length)).sort()), web.base);
    const ids = [];
    for (const [i, path] of ['/mail', '/docs', '/last'].entries()) ids.push(await page.evaluate(([url, left]) => chrome.windows.create({ url, left, top: 60, width: 640, height: 480 }).then(w => w.id), [web.base + path, 40 + 200 * i]));
    await wait(2500);
    for (const id of ids.slice(0, 2)) { await page.evaluate(i => chrome.windows.remove(i), id); await wait(1300); }
    await b.ctx.close();
    b = await start({ profile, headed: true, args: [...ONE_SCREEN, '--restore-last-session'] });
    page = await b.openPage('popup.html', 400, 700);
    await until(() => b.send(page, { action: 'getScreens' }).then(s => s.missing), Boolean, 12000);
    await page.reload(); await wait(800);
    check('two windows are missing, and Chrome has not been asked for anything', same(await open(), ['/last']) && !await page.evaluate(() => chrome.permissions.contains({ permissions: ['sessions'] })), await open());
    await page.locator('#screens-actions .btn-primary').click();
    await sayYes();
    const now = await until(open, all => all.length === 3, 12000);
    check('one click and a yes to Chrome: they are open again', same(now, ['/docs', '/last', '/mail']), now);
    check('without starting the extension again', !page.isClosed() && (await b.send(page, { action: 'getScreens' })).missing === null, await b.send(page, { action: 'getScreens' }).then(s => s.missing));
    await b.send(page, { action: 'setReopen', always: false });
    check('turned off, the permission goes back', !await page.evaluate(() => chrome.permissions.contains({ permissions: ['sessions'] })));
    check('no page reported an error', b.errors.length === 0, b.errors);
  } finally { await b.ctx.close(); web.close(); }
}

main("Chrome's permission", async () => {
  await closedWindows();

  const profile = temporaryFolder('wlm-permission-');
  const helper = standIn(profile);
  const b = await start({ extension: extensionCopy(OFFERED, REPO), profile, headed: true, args: ['--window-size=700,700', '--window-position=0,0'] });
  try {
    helper.install(b.id);
    await b.developerMode();
    const panel = await b.openPage('sidepanel.html', 440, 760);
    await b.send(panel, { action: 'savePreset', presetName: 'Work', layoutData: { windows: [{ left: 0, top: 0, width: 800, height: 600, tabs: [{ url: 'https://example.com/', title: 'a' }] }], displays: [] } });
    await until(() => panel.locator('.preset').count(), n => n === 1);
    await panel.locator('details.menu > summary').click();
    await panel.getByRole('menuitem', { name: 'Other programs…' }).click();
    const allow = panel.locator('#programs-allow');
    await until(() => allow.isEnabled(), Boolean);
    check('before the answer the extension cannot talk to anybody', (await b.send(panel, { action: 'getProgramsState' })).state === 'ask');
    const pages = new Set(b.ctx.pages());
    await allow.click();
    await sayYes();

    const after = await until(() => b.ctx.pages().find(page => !pages.has(page) && /sidepanel\.html\?programs=Work/.test(page.url())), Boolean, 15000);
    check('after the yes the extension starts again and comes back to the same layout', Boolean(after), b.ctx.pages().map(page => page.url()));
    await until(() => after.locator('.pick-list .choice').count(), n => n > 0, 10000);
    const listed = await after.locator('dialog').innerText();
    check('and there are the programs', /Slack/.test(listed), listed);
    await after.locator('.choice', { hasText: 'Slack' }).locator('input').check();
    await after.locator('#programs-save').click();
    const stored = await until(() => b.send(after, { action: 'getPresets' }).then(({ presets }) => presets.Work.programs), Boolean);
    check('the chosen one is in the layout', Boolean(stored) && stored[0].name === 'Slack', stored);
  } finally { await b.ctx.close(); }
});
