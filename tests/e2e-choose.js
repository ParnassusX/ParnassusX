// Which windows go into a layout, and which are never closed. Also what the keyboard and a
// screen reader need, and a narrow side panel.
//   node tests/e2e-choose.js    (headless: needs no display)
const { check, wait, until, same, desk, main, start } = require('./harness.js');

main('Choosing windows', async () => {
  const d = await desk();
  try {
    const { ask, make, move, web, page } = d;
    const paths = entry => entry.windows.map(win => win.tabs.map(tab => tab.url.replace(web.base, '')).join('+')).sort();
    const stored = async name => (await ask({ action: 'getPresets' })).presets[name];
    const exists = id => page.evaluate(w => chrome.windows.get(w).then(() => true, () => false), id);
    const mail = await make('/mail', [40, 40, 900, 700]);
    const docs = await make('/docs', [2000, 40, 900, 700]);
    const chat = await make('/chat', [300, 300, 900, 700]);
    await move(chat, { state: 'minimized' });
    await wait(700);

    // ---- The popup says what it takes, and lets the user choose ----
    const popup = await d.openPage('popup.html', 380, 760);
    await until(() => popup.locator('#what').textContent(), text => /window/.test(text));
    const what = await popup.locator('#what').textContent();
    check('the popup says how much Save takes, and what it leaves out', /^\d windows, \d tabs\. Left out: 1 minimized window\.$/.test(what), what);
    await popup.fill('#name', 'Picked');
    await popup.click('#choose');
    const rows = popup.locator('#choices .choice');
    const row = path => rows.filter({ hasText: path });
    check('every window is in the list, the minimized one without a tick', await row('mail').locator('input').isChecked() && !(await row('chat').locator('input').isChecked()) && /minimized/.test(await row('chat').innerText()), await rows.allInnerTexts());
    await row('chat').locator('input').check();
    await row('docs').locator('input').uncheck();
    await popup.click('#save-form button[type=submit]');
    await until(() => stored('Picked'), Boolean);
    const picked = await stored('Picked');
    check('exactly the windows with a tick are saved, the minimized one as when it is open', same(paths(picked).filter(p => p.startsWith('/')), ['/chat', '/mail']) && picked.windows.every(win => win.state === 'normal'), picked.windows);
    await popup.evaluate(() => { document.querySelectorAll('#choices input').forEach(box => { box.checked = false; }); });

    // ---- Automatic, offered where people save ----
    await move(chat, { state: 'normal' });
    await wait(400);
    await popup.fill('#name', 'Everything');
    await popup.click('#save-form button[type=submit]');
    await until(() => popup.locator('#match-automatic').isVisible(), Boolean);
    check('right after saving, the popup offers to open the layout automatically', await popup.locator('#match-automatic').isVisible(), await popup.locator('#match-card').innerText());
    await popup.click('#match-automatic');
    const here = await until(async () => { const { setups, current } = await ask({ action: 'getScreens' }); return setups.find(setup => setup.key === current); }, setup => setup.then === 'layout');
    check('one click, and it does', here.then === 'layout' && here.layout === 'Everything', here);
    check('and the popup says so', /opens automatically/.test(await until(() => popup.locator('#match-text').textContent(), text => /automatically/.test(text))));
    await popup.close();

    // ---- One click divides the screen of the window in use ----
    const area = await page.evaluate(() => chrome.system.display.getInfo().then(all => all.find(({ isPrimary }) => !isPrimary).workArea));
    const pages = await make('/first', [area.left + 100, 100, 900, 700]); // on the monitor, where docs is
    for (const path of ['/second', '/third']) await page.evaluate(([w, url]) => chrome.tabs.create({ windowId: w, url, active: false }).then(() => {}), [pages, web.base + path]);
    await wait(700);
    const divider = await d.openPage('popup.html', 380, 760);
    await until(() => divider.locator('#divide button').count(), n => n === 5);
    await divider.click('#divide [data-shape="halves"]');
    await wait(900);
    const half = Math.round(area.width / 2);
    check('two halves: the window in use and the other one on that screen', same(await d.box(pages), [area.left, area.top, half, area.height]) && same(await d.box(docs), [area.left + half, area.top, area.width - half, area.height]), { pages: await d.box(pages), docs: await d.box(docs), area });
    check('windows on the other screen are not touched', same(await d.box(mail), [40, 40, 900, 700]), await d.box(mail));
    await divider.click('#divide [data-shape="quarters"]');
    const inQuarters = () => page.evaluate(left => chrome.windows.getAll({ windowTypes: ['normal'] }).then(ws => ws.filter(w => w.left >= left && w.width < 1400 && w.height < 800).length), area.left);
    const quarters = await until(inQuarters, n => n === 4);
    check('four quarters: tabs come out when there are not enough windows', quarters === 4, quarters);
    await wait(500);
    await ask({ action: 'undoLastApply' }); await wait(800);
    check('and Undo gives them back', await page.evaluate(w => chrome.tabs.query({ windowId: w }).then(ts => ts.length), pages) === 3 && same(await d.box(pages), [area.left, area.top, half, area.height]));
    await divider.close();
    await page.evaluate(w => chrome.windows.remove(w), pages);
    await wait(500);

    // ---- Update asks only when other windows are open ----
    const panel = await d.openPage('sidepanel.html', 400, 800);
    const card = name => panel.locator(`.preset[data-name="${name}"]`);
    await card('Picked').locator('button:has-text("Update")').click();
    const dialog = panel.locator('dialog');
    await until(() => dialog.count(), n => n === 1);
    const ticked = await dialog.locator('.choice:has(input:checked)').allInnerTexts();
    check('with other windows open, Update asks: its own have a tick, the others do not', ticked.length === 2 && ticked.every(text => /mail|chat/.test(text)) && (await dialog.locator('.choice').count()) > 2, ticked);
    await panel.keyboard.press('Escape');
    await wait(300);
    check('Escape changes nothing', same(paths(await stored('Picked')), paths(picked)));
    await card('Picked').locator('button:has-text("Update")').click();
    await dialog.locator('#update-chosen').click();
    await wait(500);
    check('and Update keeps to them', same(paths(await stored('Picked')), ['/chat', '/mail']), paths(await stored('Picked')));

    // ---- One window out of a layout ----
    await card('Everything').locator('details.tab-details summary').click();
    const before = (await stored('Everything')).windows.length;
    await card('Everything').locator('.window-remove').first().click();
    await until(async () => (await stored('Everything')).windows.length, n => n === before - 1);
    check('one click takes a window out of a layout, and its list stays open', (await stored('Everything')).windows.length === before - 1 && await card('Everything').locator('details.tab-details').evaluate(el => el.open));
    await ask({ action: 'undoPresetChange' });
    check('and Undo puts it back', (await stored('Everything')).windows.length === before);

    // ---- The keyboard stays where it was ----
    await wait(500);
    await card('Picked').locator('.preset-actions button').first().focus();
    await panel.keyboard.press('Enter');
    await wait(1200);
    const focused = await panel.evaluate(() => ({ card: document.activeElement.closest('[data-name]')?.dataset.name, label: document.activeElement.textContent }));
    check('after Apply the focus is still on that button', focused.card === 'Picked' && /Apply/.test(focused.label), focused);

    // ---- What is never closed ----
    await page.evaluate(() => chrome.storage.sync.set({ presetBehavior: 'close_all' }));
    const other = await make('/other', [600, 250, 900, 700]);
    const settings = await page.evaluate(() => chrome.windows.create({ url: 'chrome://version', left: 700, top: 300, width: 900, height: 700 }).then(win => win.id));
    const inUse = await make('/writing', [500, 200, 900, 700]); // the last one opened: without a display the focus cannot be moved
    await wait(500);
    await ask({ action: 'setShortcutSlot', index: 1, presetName: 'Picked' });
    const pressed = await d.worker().evaluate(() => runShortcut(0));
    await wait(500);
    check('a shortcut that closes the others keeps the window in use', await exists(inUse) && !(await exists(other)), pressed);
    check('a window that Undo could not open again stays, and that is said', await exists(settings) && /Not closed.*: 1 window\./.test(pressed.message), pressed.message);
    await page.evaluate(() => chrome.storage.sync.remove('presetBehavior'));

    // ---- A narrow panel, as at 200% ----
    const session = await d.ctx.newCDPSession(panel);
    await session.send('Emulation.setDeviceMetricsOverride', { width: 200, height: 700, deviceScaleFactor: 2, mobile: false });
    const wide = {};
    for (const tab of ['presets', 'library', 'screens', 'settings']) {
      await panel.click(`#tab-${tab}`); await wait(350);
      const out = await panel.evaluate(() => (document.documentElement.scrollWidth <= 200 ? [] : [...document.querySelectorAll('body *')]
        .map(e => ({ e, right: e.getBoundingClientRect().right })).filter(({ right }) => right > 200)
        .map(({ e, right }) => `${e.tagName}.${e.className} ${right.toFixed(1)} ${e.textContent.trim().slice(0, 30)}`)));
      if (out.length) wide[tab] = out;
    }
    check('in a panel 200 pixels wide nothing is cut off', Object.keys(wide).length === 0, wide);
    check('no error in any page', d.errors.length === 0, d.errors);
  } finally {
    await d.close();
  }

  // ---- A language there is no translation for ----
  const german = await start({ args: ['--lang=de'], env: { ...process.env, LANGUAGE: 'de', LANG: 'de_DE.UTF-8' } });
  try {
    const page = await german.openPage('popup.html');
    const { ui, page: declared } = await page.evaluate(() => ({ ui: chrome.i18n.getUILanguage(), page: document.documentElement.lang }));
    check('where the text is English the page says English, or it would be read out with German sounds', ui.startsWith('de') && declared === 'en', { ui, declared });
  } finally {
    await german.ctx.close();
  }
});
