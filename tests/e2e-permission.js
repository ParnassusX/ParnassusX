// Turning on "other programs" for real: Chrome's own question, answered with the
// keyboard, the restart of the extension after it, and the list. It needs a screen, a
// window manager and xdotool, so it is not among the tests that run everywhere:
//   xvfb-run -a -s "-screen 0 1400x900x24" sh -c "openbox & node tests/e2e-permission.js"
const { spawnSync } = require('child_process');
const { check, wait, until, start, extensionCopy, temporaryFolder, main } = require('./harness.js');
const { standIn, OFFERED } = require('./fake/programs.js');

main("Chrome's permission", async () => {
  const profile = temporaryFolder('wlm-permission-');
  const helper = standIn(profile);
  const b = await start({ extension: extensionCopy(OFFERED), profile, headed: true, args: ['--window-size=700,700', '--window-position=0,0'] });
  try {
    helper.install(b.id);
    // An unpacked extension may start again only in developer mode, which is on for
    // whoever loads one by hand. One from the store has no such rule.
    const settings = await b.ctx.newPage();
    await settings.goto('chrome://extensions');
    await settings.evaluate(() => new Promise(resolve => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, resolve)));
    await settings.close();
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
    await wait(1200);
    spawnSync('xdotool', ['key', 'Tab']); await wait(300); spawnSync('xdotool', ['key', 'Return']);

    const after = await until(() => b.ctx.pages().find(page => !pages.has(page) && /sidepanel\.html\?programs=Work/.test(page.url())), Boolean, 15000);
    check('after the yes the extension starts again and comes back to the same layout', Boolean(after), b.ctx.pages().map(page => page.url()));
    await until(() => after.locator('.program-list .choice').count(), n => n > 0, 10000);
    const listed = await after.locator('dialog').innerText();
    check('and there are the programs', /Slack/.test(listed), listed);
    await after.locator('.choice', { hasText: 'Slack' }).locator('input').check();
    await after.locator('#programs-save').click();
    const stored = await until(() => b.send(after, { action: 'getPresets' }).then(({ presets }) => presets.Work.programs), Boolean);
    check('the chosen one is in the layout', Boolean(stored) && stored[0].name === 'Slack', stored);
  } finally { await b.ctx.close(); }
});
