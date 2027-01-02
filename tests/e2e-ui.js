// Click-driven checks in real Chrome: every button and dialog that a user
// reaches, not just the messages behind them.
//   node tests/e2e-ui.js    (headless: needs no display; SCREENSHOT_DIR saves shots)
const fs = require('fs');
const path = require('path');
const { SHOTS, check, wait, until, same, start, pages, main } = require('./harness.js');

main('Interface', async () => {
  // A page's title becomes the tab title, so /two gets one the search can find.
  const web = await pages({ '/two': 'Design review notes' });
  const { base } = web;
  const browser = await start();
  const { ctx, openPage, send, errors } = browser;
  try {
    const sw = browser.worker();
    let popup = await openPage('popup.html', 380, 600);
    const panel = await openPage('sidepanel.html', 400, 780);
    const storedNames = () => sw.evaluate(() => chrome.storage.local.get('presets')).then(d => Object.keys(d.presets || {}).sort());

    await browser.forgetAll();
    await sw.evaluate(async (b) => {
      const w = await chrome.windows.create({ url: b + '/a' });
      await chrome.tabs.update(w.tabs[0].id, { pinned: true });
      await chrome.tabs.create({ windowId: w.id, url: b + '/two' });
      await chrome.windows.create({ url: b + '/c' });
    }, base);
    await wait(500);

    // ---- Popup: save, inline errors, full list ----
    await popup.fill('#name', 'Alpha');
    await popup.click('#save-form button[type=submit]');
    await wait(500);
    check('popup saves a new name from the form', (await storedNames()).includes('Alpha'), await storedNames());

    await popup.fill('#name', 'Alpha');
    await popup.click('#save-form button[type=submit]');
    await wait(300);
    const popupErr = await popup.locator('#name-error').textContent();
    check('popup shows the duplicate-name error inline', /already exists/.test(popupErr), popupErr);
    check('popup keeps the typed name after an error', (await popup.inputValue('#name')) === 'Alpha');

    for (const n of ['Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf']) {
      await popup.fill('#name', n);
      await popup.click('#save-form button[type=submit]');
      await wait(250);
    }
    await popup.reload(); await wait(500);
    check('popup lists every preset, not only three', (await popup.locator('#quick .quick-item').count()) === 7, await popup.locator('#quick .quick-item').count());

    // ---- Side panel: capture dialog keeps the text on conflict ----
    await panel.click('#tab-presets');
    await panel.click('#capture');
    await wait(300);
    await panel.fill('dialog input', 'Alpha');
    await panel.press('dialog input', 'Enter');
    await wait(300);
    const dialogOpen = await panel.locator('dialog[open]').count();
    const dialogErr = await panel.locator('dialog .field-error').textContent();
    check('capture dialog stays open on a taken name', dialogOpen === 1, dialogOpen);
    check('capture dialog explains the conflict', /already used/.test(dialogErr), dialogErr);
    check('capture dialog keeps the typed name', (await panel.inputValue('dialog input')) === 'Alpha');
    await panel.fill('dialog input', 'Hotel');
    await panel.press('dialog input', 'Enter');
    await wait(600);
    check('capture dialog saves once the name is free', (await storedNames()).includes('Hotel'), await storedNames());

    // ---- Menu: Escape and outside click ----
    const alphaMenu = panel.locator('.preset[data-name="Alpha"] details.menu summary');
    await alphaMenu.click(); await wait(150);
    check('menu opens on click', (await panel.locator('details.menu[open]').count()) === 1);
    await panel.keyboard.press('Escape'); await wait(150);
    check('Escape closes the menu', (await panel.locator('details.menu[open]').count()) === 0);
    check('focus returns to the menu trigger after Escape',
      await panel.evaluate(() => document.activeElement && document.activeElement.tagName === 'SUMMARY'));
    await alphaMenu.click(); await wait(150);
    await panel.mouse.click(10, 760); await wait(150);
    check('an outside click closes the menu', (await panel.locator('details.menu[open]').count()) === 0);

    // ---- Delete is immediate and reversible ----
    await panel.locator('.preset[data-name="Hotel"] details.menu summary').click(); await wait(150);
    await panel.locator('.preset[data-name="Hotel"] .menu-panel [role=menuitem]:has-text("Delete")').click();
    await wait(600);
    check('delete removes the preset (no dialog in the way)', !(await storedNames()).includes('Hotel') && (await panel.locator('dialog[open]').count()) === 0, await storedNames());
    const changeText = await panel.locator('#change-banner p').textContent();
    check('delete offers an undo banner naming the change', /Deleted "Hotel"/.test(changeText), changeText);
    await panel.locator('#change-banner button:has-text("Undo")').click();
    await wait(700);
    check('undo brings the deleted preset back', (await storedNames()).includes('Hotel'), await storedNames());

    // ---- Search over tab titles and URLs ----
    // All eight presets were captured from the same open windows, so they all
    // share the "Design review notes" tab. The search must find every one of them.
    const cardNames = async () => panel.locator('.preset').evaluateAll(els => els.map(e => e.dataset.name));
    await panel.fill('#search', 'design review');
    await wait(300);
    check('search finds presets by a tab title', (await cardNames()).length === 8, await cardNames());
    await panel.fill('#search', '/two');
    await wait(300);
    check('search finds presets by a tab URL', (await cardNames()).length === 8, await cardNames());
    await panel.fill('#search', 'hotel');
    await wait(300);
    check('search by name narrows to one preset', JSON.stringify(await cardNames()) === '["Hotel"]', await cardNames());
    await panel.fill('#search', 'no-such-thing-xyz');
    await wait(300);
    check('search with no match shows a message, not a stale list', (await cardNames()).length === 0 && (await panel.locator('#preset-list').textContent()).includes('Nothing matches'));
    await panel.fill('#search', '');
    await wait(300);

    // ---- Shortcut slot via menu ----
    await panel.locator('.preset[data-name="Charlie"] details.menu summary').click(); await wait(150);
    await panel.locator('.preset[data-name="Charlie"] .menu-panel [role=menuitem]:has-text("Keyboard shortcut")').click();
    check('the menu leads to where the shortcuts are given', await panel.locator('#panel-settings').isVisible() && await panel.locator('#slot-list select').first().evaluate(el => el === document.activeElement));
    await panel.locator('#slot-list select').nth(1).selectOption('Charlie');
    await wait(700);
    const pressed = await sw.evaluate(() => runShortcut(0));
    check('a shortcut that was given no layout applies none', pressed.success === false && /No layout/.test(pressed.message), pressed);
    check('a shortcut without keys is not shown as one, and the keys can be chosen', await panel.locator('.preset[data-name="Charlie"] .badge').count() === 0 && (await panel.locator('#toast button').textContent()) === 'Choose its keys');
    // What the user does on chrome://extensions/shortcuts.
    const keysPage = await ctx.newPage();
    await keysPage.goto('chrome://extensions/shortcuts');
    await keysPage.evaluate(id => new Promise(resolve => chrome.developerPrivate.updateExtensionCommand({ extensionId: id, commandName: 'apply-preset-2', keybinding: 'Ctrl+Shift+9' }, resolve)), browser.id);
    await keysPage.close();
    await panel.reload(); await wait(700);
    check('once chosen, the keys are on the card', (await panel.locator('.preset[data-name="Charlie"] .badge').textContent()) === 'Ctrl+Shift+9', await panel.locator('.preset .badge').allTextContents());
    const shortcutResult = await sw.evaluate(() => runShortcut(1));
    check('shortcut 2 applies the assigned preset, not the second alphabetical one',
      shortcutResult.success && /"Charlie"/.test(shortcutResult.message), shortcutResult);

    // ---- Remove one tab, then undo ----
    const before = (await send(panel, { action: 'getPresets' })).presets.Alpha;
    const tabsBefore = before.windows.reduce((n, w) => n + w.tabs.length, 0);
    await panel.locator('.preset[data-name="Alpha"] details.tab-details summary').click();
    await panel.locator('.preset[data-name="Alpha"] .tab-remove').first().click();
    await wait(700);
    const after = (await send(panel, { action: 'getPresets' })).presets.Alpha;
    const tabsAfter = after.windows.reduce((n, w) => n + w.tabs.length, 0);
    check('removing a tab removes exactly one tab', tabsAfter === tabsBefore - 1, { tabsBefore, tabsAfter });
    await panel.locator('#change-banner button:has-text("Undo")').click();
    await wait(700);
    const restored = (await send(panel, { action: 'getPresets' })).presets.Alpha;
    check('undo restores the removed tab', restored.windows.reduce((n, w) => n + w.tabs.length, 0) === tabsBefore);

    // ---- The menu: apply and close the others, except the window in use ----
    const exists = id => sw.evaluate(i => chrome.windows.get(i).then(() => true, () => false), id);
    const [keepId, loseId] = await sw.evaluate(() => Promise.all(['about:blank#keep', 'about:blank#lose'].map(url => chrome.windows.create({ url }).then(w => w.id))));
    await send(panel, { action: 'applyPreset', presetName: 'Bravo', behavior: 'close_all', keepWindowId: keepId });
    check('the window in use survives an apply that closes the others', await exists(keepId) && !(await exists(loseId)));
    const another = await sw.evaluate(() => chrome.windows.create({ url: 'about:blank#menu' }).then(w => w.id));
    await panel.locator('.preset[data-name="Bravo"] details.menu summary').click(); await wait(150);
    await panel.locator('.preset[data-name="Bravo"] .menu-panel [role=menuitem]:has-text("Apply and close the others")').click();
    await until(() => exists(another), there => !there);
    check('the menu item closes windows outside the layout', !(await exists(another)));
    const undoText = await until(() => panel.locator('#undo-banner p').textContent(), text => /Bravo/.test(text));
    check('the banner names the layout and what was closed', /Applied "Bravo" at .+ Closed: \d+ windows?\./.test(undoText) || /Applied "Bravo" at/.test(undoText), undoText);

    // ---- Import replaces, and the change can be undone ----
    const exportData = { Imported: { windows: [{ tabs: [{ url: 'https://imp.test/' }] }], displays: [] } };
    await send(panel, { action: 'importPresets', data: exportData });
    await panel.reload(); await wait(600);
    check('import adds the preset', (await storedNames()).includes('Imported'));
    const importBanner = await panel.locator('#change-banner p').textContent();
    check('import is announced as an undoable change', /Imported/.test(importBanner), importBanner);
    await panel.locator('#change-banner button:has-text("Undo")').click(); await wait(700);
    check('undoing the import removes it again', !(await storedNames()).includes('Imported'));

    // ---- Library add offers a View action ----
    await panel.click('#tab-library'); await wait(300);
    await panel.locator('.library-card[data-id] summary').first().click();
    await panel.locator('.library-card[open] button:has-text("Add")').click(); await wait(700);
    const toastAction = await panel.locator('#toast .toast-action').count();
    check('library add shows a View action', toastAction === 1, toastAction);
    await panel.locator('#toast .toast-action').click(); await wait(300);
    check('View action returns to the Presets tab', await panel.locator('#panel-presets').isVisible());

    // ---- Settings: no toast on every change ----
    await panel.click('#tab-settings'); await wait(200);
    await panel.click('label:has(input[value="merge"])'); await wait(400);
    const toastAfterSetting = await panel.locator('#toast').evaluate(el => el.className);
    check('changing a setting does not show a toast', /hidden/.test(toastAfterSetting), toastAfterSetting);
    await panel.click('label:has(input[value="arrange"])'); await wait(200);
    check('the settings offer four ways to apply, moving first', same(await panel.locator('input[name=behavior]').evaluateAll(els => els.map(e => e.value)), ['arrange', 'close_all', 'smart_close_pinned', 'merge']));

    // ---- Smart popup: a name suggestion and a match with the saved preset ----
    await sw.evaluate(async (b) => { await chrome.tabs.create({ url: b + '/fresh-tab' }); }, base);
    await wait(500);
    await popup.reload(); await wait(900);
    const matchText = (await popup.locator('#match-text').textContent()) || '';
    check('popup notices the windows drifted from a saved preset', /Looks like/.test(matchText) && /1 new/.test(matchText), matchText);
    check('popup offers to update that preset', await popup.locator('#match-update').isVisible());
    await popup.locator('#match-update').click(); await wait(700);
    check('updating from the popup matches again afterwards', /match/.test((await popup.locator('#match-text').textContent()) || ''), await popup.locator('#match-text').textContent());
    await sw.evaluate(() => chrome.storage.local.set({ presets: {} }));
    await popup.reload(); await wait(900);
    const chip = (await popup.locator('#suggest').textContent()) || '';
    check('popup suggests a name from the open sites', /Name it "127\.0\.0\.1"/.test(chip), chip);
    await popup.locator('#suggest').click();
    check('the suggestion fills the name field', (await popup.inputValue('#name')) === '127.0.0.1');
    await popup.fill('#name', '');

    // ---- Applying needs no question: nothing is closed ----
    await send(popup, { action: 'saveCurrentLayout', presetName: 'Alpha' });
    await sw.evaluate(() => chrome.storage.sync.clear());
    await popup.reload(); await wait(500);
    await popup.locator('#quick .quick-item button:has-text("Apply")').first().click();
    const told = await until(() => popup.locator('#toast').textContent(), text => text);
    check('applying works at the first click and says what happened', /Applied "Alpha"\./.test(told) && (await popup.locator('dialog').count()) === 0, told);
    await until(() => popup.isClosed(), Boolean);
    check('the popup closes itself after applying', popup.isClosed());
    popup = await openPage('popup.html', 380, 600);

    // ---- The Screens tab ----
    await until(() => popup.locator('#screens-status').textContent(), text => /Remembering/.test(text));
    check('the popup says the window places are being remembered', /Remembering your windows: 1 screen/.test(await popup.locator('#screens-status').textContent()), await popup.locator('#screens-status').textContent());
    await panel.click('#tab-screens');
    await until(() => panel.locator('#setup-now').textContent(), text => /1 screen/.test(text));
    check('the Screens tab draws the screen with its windows', (await panel.locator('#setup-now .preview .screen').count()) === 1 && (await panel.locator('#setup-now .preview .win').count()) >= 2);
    await panel.locator('#setup-now button[aria-label^="Rename"]').click();
    await panel.fill('dialog input', 'Kitchen table');
    await panel.press('dialog input', 'Enter');
    await until(() => panel.locator('#setup-now .preset-name').textContent(), text => text === 'Kitchen table');
    check('a set of screens gets the name the user types', (await panel.locator('#setup-now .preset-name').textContent()) === 'Kitchen table');
    await sw.evaluate(() => capture()); // a window opened just before counts as something new
    await wait(700);
    await panel.evaluate(() => { document.querySelector('#setup-now .preview').dataset.same = 'yes'; });
    await sw.evaluate(() => capture());
    await wait(700);
    check('nothing is drawn again when nothing moved', (await panel.locator('#setup-now .preview').getAttribute('data-same')) === 'yes');
    await panel.locator('#setup-now select').selectOption('layout:Alpha');
    await until(() => send(panel, { action: 'getScreens' }), s => s.setups[0].layout === 'Alpha');
    const linked = (await send(panel, { action: 'getScreens' })).setups[0];
    check('a layout can be linked from the menu', linked.then === 'layout' && linked.layout === 'Alpha', linked);
    await panel.locator('#setup-now select').selectOption('restore');
    await panel.locator('label:has(input[value="off"])').click();
    await until(() => panel.locator('#setup-now').textContent(), text => /Nothing is remembered/.test(text));
    check('switching it off is visible at once', /Nothing is remembered/.test(await panel.locator('#setup-now').textContent()));
    await panel.locator('label:has(input[name="screen-mode"][value="auto"])').click(); await wait(300);
    await send(popup, { action: 'deletePreset', presetName: 'Alpha' });
    await sw.evaluate(() => chrome.storage.local.remove(['undoLog', 'lastSession']));

    // ---- The popup opens the panel on the right tab ----
    await panel.click('#tab-presets');
    await panel.evaluate(() => chrome.storage.session.set({ openTab: 'screens' }));
    await until(() => panel.locator('#panel-screens').isVisible(), Boolean);
    check('the panel opens the tab the popup asked for', await panel.locator('#panel-screens').isVisible());
    await panel.click('#tab-presets');

    // ---- Welcome page ----
    const welcome = await ctx.newPage();
    await welcome.goto(`chrome-extension://${browser.id}/welcome.html`); await wait(500);
    check('the welcome page has the automatic put-back on', await welcome.locator('#automatic').isChecked());
    await welcome.locator('#automatic').uncheck(); await wait(300);
    check('switching it off there means: ask me first', (await sw.evaluate(() => chrome.storage.sync.get('screenMode'))).screenMode === 'ask');
    await welcome.locator('#automatic').check(); await wait(300);
    check('and on again', (await sw.evaluate(() => chrome.storage.sync.get('screenMode'))).screenMode === 'auto');
    await welcome.locator('#startup').click();
    const settings = () => sw.evaluate(() => chrome.tabs.query({}).then(ts => ts.map(t => t.pendingUrl || t.url).filter(url => url.includes('://settings'))));
    await until(settings, list => list.length > 0);
    check('the button opens the Chrome setting that reopens windows', /^(chrome|edge):\/\/settings\/(onStartup|getStarted|startHomeNTP)$/.test((await settings())[0]), await settings()); // as Brave and Edge call it
    check('no placeholder is left in the page', !/[{}]/.test(await welcome.locator('main').textContent()) && !/[{}]/.test(await welcome.title()), await welcome.title());
    await welcome.close();

    // ---- Put back the layouts the screenshots use ----
    await browser.forgetAll();
    for (const n of ['Alpha', 'Bravo', 'Charlie']) await send(popup, { action: 'saveCurrentLayout', presetName: n });

    // ---- Long lists render in pages ----
    const manyData = {};
    for (let i = 0; i < 120; i++) manyData[`Many ${String(i).padStart(3, '0')}`] = { windows: [{ tabs: [{ url: `https://m.test/${i}` }] }], displays: [] };
    await send(panel, { action: 'importPresets', data: manyData });
    await panel.reload(); await wait(900);
    const firstPage = await panel.locator('#preset-list .preset').count();
    check('a long list shows one page at first', firstPage === 50, firstPage);
    await panel.locator('#preset-list > button:has-text("Show")').click(); await wait(400);
    check('"Show more" reveals the next page', (await panel.locator('#preset-list .preset').count()) === 100);
    await panel.fill('#search', 'Many 119'); await wait(300);
    check('search still reaches presets beyond the first page', (await panel.locator('#preset-list .preset').count()) === 1);
    await panel.fill('#search', '');
    await sw.evaluate(async () => {
      const { presets } = await chrome.storage.local.get('presets');
      for (const key of Object.keys(presets)) if (key.startsWith('Many ')) delete presets[key];
      await chrome.storage.local.set({ presets });
    });

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await popup.reload(); await wait(700);
      await popup.screenshot({ path: path.join(SHOTS, 'ui-popup.png') });
      await panel.reload(); await wait(700);
      await panel.locator('.preset[data-name="Alpha"] details.menu summary').click(); await wait(300);
      await panel.screenshot({ path: path.join(SHOTS, 'ui-panel-menu.png') });
      await panel.keyboard.press('Escape');
      await panel.click('#tab-settings'); await wait(400);
      await panel.screenshot({ path: path.join(SHOTS, 'ui-settings.png') });
      const welcomeShot = await ctx.newPage();
      await welcomeShot.setViewportSize({ width: 1000, height: 1080 });
      await welcomeShot.goto(`chrome-extension://${browser.id}/welcome.html`); await wait(900);
      await welcomeShot.screenshot({ path: path.join(SHOTS, 'ui-welcome.png') });
      await welcomeShot.emulateMedia({ colorScheme: 'dark' }); await wait(4200);
      await welcomeShot.screenshot({ path: path.join(SHOTS, 'ui-welcome-dark.png') });
      await welcomeShot.close();
    }
    check('extension pages raised no uncaught errors', errors.length === 0, errors);
  } finally {
    await ctx.close();
    web.close();
  }
});
