// Applying a layout in real Chrome: what is open is moved and never reloaded,
// what is missing is opened, nothing is opened twice, and Undo takes it all back.
//   node tests/e2e-apply.js    (headless: needs no display)
const { check, wait, until, same, desk, main } = require('./harness.js');

main('Apply', async () => {
  const d = await desk();
  try {
    const { ctx, page, web, ask, make, move, box } = d;
    const addTab = (windowId, path, extra = {}) => page.evaluate(o => chrome.tabs.create(o).then(t => t.id), { windowId, url: web.base + path, active: false, ...extra });
    const layoutOf = () => page.evaluate(base => chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }).then(ws => ws
      .map(w => ({ id: w.id, at: [w.left, w.top, w.width, w.height], tabs: w.tabs.filter(t => (t.url || t.pendingUrl).startsWith(base)).map(t => (t.url || t.pendingUrl).slice(base.length) + (t.pinned ? '*' : '')) }))
      .filter(w => w.tabs.length)), web.base);
    const holding = async path => (await layoutOf()).find(w => w.tabs.some(t => t.replace('*', '') === path));
    const tabId = path => page.evaluate(url => chrome.tabs.query({}).then(ts => ts.find(t => t.url === url)?.id), web.base + path);
    const apply = (name, more = {}) => ask({ action: 'applyPreset', presetName: name, ...more });
    await until(() => page.evaluate(() => chrome.tabs.query({}).then(ts => ts.length)), n => n >= 2);

    const talk = await make('/mail', [20, 20, 900, 800]);
    await addTab(talk, '/calendar');
    const docs = await make('/doc-a', [2000, 60, 1200, 1000]);
    await addTab(docs, '/doc-b');
    await until(layoutOf, ws => ws.flatMap(w => w.tabs).length === 4);
    await page.evaluate(id => chrome.tabs.update(id, { pinned: true }), await tabId('/mail'));
    await wait(400);
    await ask({ action: 'saveCurrentLayout', presetName: 'Work' });

    // ---- A messy afternoon ----
    const news = await make('/news', [500, 300, 800, 600]);
    await move(talk, { left: 700, top: 200, width: 700, height: 500 });
    await move(docs, { left: 100, top: 100, width: 700, height: 500 });
    const mailTab = await tabId('/mail');
    await page.evaluate(([id, w]) => chrome.tabs.move(id, { windowId: w, index: 0 }), [mailTab, news]);
    await page.evaluate(id => chrome.tabs.remove(id), await tabId('/doc-b'));
    const mailPage = ctx.pages().find(p => p.url() === web.base + '/mail');
    await mailPage.evaluate(() => { window.draft = 'half a sentence'; });
    await wait(300);
    const messy = await layoutOf();

    const applied = await apply('Work');
    const tidy = await layoutOf();
    check('the open windows go to their places', same(await box(talk), [20, 20, 900, 800]) && same(await box(docs), [2000, 60, 1200, 1000]), tidy);
    check('the tab that had moved to another window is brought back, pinned', (await holding('/mail')).id === talk && (await holding('/mail')).tabs.includes('/mail*'), await holding('/mail'));
    check('it is the same page, not a reload: what was typed is still there', (await mailPage.evaluate(() => window.draft)) === 'half a sentence');
    check('only the missing page is opened, in the right window', same((await holding('/doc-b')).tabs, ['/doc-a', '/doc-b']) && (await holding('/doc-b')).id === docs, await holding('/doc-b'));
    check('windows outside the layout are left alone', same((await holding('/news')).at, [500, 300, 800, 600]));
    check('the message says what happened', /2 windows moved, 1 tab opened\.$/.test(applied.message), applied.message);

    const again = await apply('Work');
    check('applying twice changes nothing', /already in place/.test(again.message) && (await layoutOf()).flatMap(w => w.tabs).length === tidy.flatMap(w => w.tabs).length, again.message);

    // ---- Undo ----
    await page.evaluate(([id, w]) => chrome.tabs.move(id, { windowId: w, index: 0 }), [mailTab, news]);
    await page.evaluate(id => chrome.tabs.remove(id), await tabId('/doc-b'));
    await move(talk, { left: 700, top: 200, width: 700, height: 500 });
    await move(docs, { left: 100, top: 100, width: 700, height: 500 });
    const groupOf = path => page.evaluate(url => chrome.tabs.query({}).then(ts => ts.find(t => t.url === url).groupId), web.base + path);
    const group = await page.evaluate(ids => chrome.tabs.group({ tabIds: ids.tabs, createProperties: { windowId: ids.window } }), { tabs: [mailTab, await tabId('/news')], window: news });
    await apply('Work');
    check('a tab that changes window leaves its group', (await groupOf('/mail')) !== group && (await groupOf('/news')) === group);
    const undone = await ask({ action: 'undoLastApply' });
    const after = await layoutOf();
    check('undo puts it back in its group', (await groupOf('/mail')) === group, [await groupOf('/mail'), group]);
    check('undo restores places, tabs, pins and what was open', undone.success && same(after, messy), { before: messy, after });
    check('the typed text survives the round trip too', (await mailPage.evaluate(() => window.draft)) === 'half a sentence');
    check('there is nothing left to undo', (await ask({ action: 'getLastSession' })).session === null);

    // ---- Undo does not close a page the user went on using ----
    await apply('Work');
    const docB = ctx.pages().find(p => p.url() === web.base + '/doc-b') || await until(() => ctx.pages().find(p => p.url() === web.base + '/doc-b'), Boolean);
    // As a person does it: that tab comes to the front, and then a link is clicked.
    const used = await tabId('/doc-b');
    await page.evaluate(id => chrome.tabs.update(id, { active: true }).then(tab => chrome.windows.update(tab.windowId, { focused: true })), used);
    await wait(700);
    await docB.goto(web.base + '/somewhere-else');
    await wait(500);
    const partial = await ask({ action: 'undoLastApply' });
    check('undo keeps a page that was used since, and says so', !!(await holding('/somewhere-else')) && /Not closed.*1 tab/.test(partial.message), partial.message);
    await page.evaluate(id => chrome.tabs.remove(id), await tabId('/somewhere-else'));

    // ---- A double click ----
    const count = (await layoutOf()).flatMap(w => w.tabs).length;
    await Promise.all([apply('Work'), apply('Work')]);
    check('a double click opens nothing twice', (await layoutOf()).flatMap(w => w.tabs).filter(t => t.startsWith('/doc-b')).length === 1, count);

    // ---- Closing the rest, on request, and undoing that ----
    const closed = await apply('Work', { behavior: 'close_all', keepWindowId: talk });
    check('"close the others" closes only windows outside the layout', !(await holding('/news')) && !!(await holding('/mail')) && /closed\.$/.test(closed.message), closed.message);
    check('and the layout itself was not reloaded', (await mailPage.evaluate(() => window.draft)) === 'half a sentence');
    await apply('Work', { behavior: 'close_all', keepWindowId: talk }); // a second click, by mistake
    await ask({ action: 'undoLastApply' });
    const newsBack = await until(() => holding('/news'), Boolean);
    check('undo reopens the closed window where it was, even after a second click', newsBack && same(newsBack.at, [500, 300, 800, 600]), newsBack);

    // ---- A window that the layout empties ----
    await page.evaluate(([id, at]) => chrome.windows.create({ tabId: id, left: at[0], top: at[1], width: at[2], height: at[3] }), [await tabId('/calendar'), [900, 400, 640, 480]]);
    await wait(300);
    await apply('Work');
    check('a window whose only tab moved away is gone', (await layoutOf()).every(w => !same(w.at, [900, 400, 640, 480])));
    await ask({ action: 'undoLastApply' });
    const calendar = await holding('/calendar');
    check('undo makes that window again', same(calendar.at, [900, 400, 640, 480]) && same(calendar.tabs, ['/calendar']), calendar);

    // ---- Always a new copy ----
    const before = (await layoutOf()).length;
    await apply('Work', { behavior: 'merge' });
    check('"new copy" opens every window again', (await layoutOf()).length === before + 2, (await layoutOf()).length);
    await ask({ action: 'undoLastApply' });
    check('and undo closes the copy', (await layoutOf()).length === before, (await layoutOf()).length);

    // ---- Split View ----
    if (await page.evaluate(() => typeof chrome.tabs.createSplit === 'function')) {
      const pair = await make('/left', [2100, 200, 1400, 900]);
      const right = await addTab(pair, '/right');
      await until(() => holding('/right'), Boolean);
      const splitOf = () => page.evaluate(w => chrome.tabs.query({ windowId: w }).then(ts => ts.map(t => t.splitViewId > -1)), pair);
      await page.evaluate(ids => chrome.tabs.createSplit(ids), [await tabId('/left'), right]);
      await wait(300);
      await ask({ action: 'saveCurrentLayout', presetName: 'Side by side' });
      const stored = (await ask({ action: 'getPresets' })).presets['Side by side'].windows.find(w => w.tabs.some(t => t.url.endsWith('/left')));
      check('two tabs side by side are saved as a pair', stored.tabs.length === 2 && stored.tabs.every(t => t.split === stored.tabs[0].split && t.split !== undefined), stored.tabs);
      await page.evaluate(async id => { await chrome.tabs.unsplit((await chrome.tabs.get(id)).splitViewId); }, right);
      await apply('Side by side');
      check('applying shows them side by side again', same(await splitOf(), [true, true]), await splitOf());
      await ask({ action: 'undoLastApply' });
      check('undo separates them again', same(await splitOf(), [false, false]), await splitOf());
      await page.evaluate(w => chrome.windows.remove(w), pair);
      await apply('Side by side');
      const fresh = (await holding('/left')).id;
      const freshSplit = await page.evaluate(w => chrome.tabs.query({ windowId: w }).then(ts => ts.map(t => t.splitViewId > -1)), fresh);
      check('a window that has to be opened gets its pair too', same(freshSplit, [true, true]), freshSplit);
    } else {
      check('this Chrome has no Split View for extensions: skipped', true);
    }
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); }
});
