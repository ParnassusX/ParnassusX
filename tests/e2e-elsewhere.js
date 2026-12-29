// A layout opened from outside its list: by its address, which a web page must not be able
// to use, from the address bar, and at a set time. The command line needs a Chrome with a
// display: that is in e2e-permission.js.
//   node tests/e2e-elsewhere.js    (headless: needs no display)
const { check, wait, until, same, desk, main } = require('./harness.js');

main('From elsewhere', async () => {
  const d = await desk();
  try {
    const { ask, make, move, web, page, ctx, id } = d;
    const layoutData = (...windows) => ({ displays: [], windows: windows.map(([path, left]) => ({ left, top: 60, width: 900, height: 700, tabs: [{ url: web.base + path, active: true }] })) });
    const open = () => page.evaluate(base => chrome.tabs.query({}).then(ts => ts.map(t => t.url || t.pendingUrl).filter(u => u.startsWith(base)).map(u => u.slice(base.length)).sort()), web.base);
    const links = () => page.evaluate(() => chrome.tabs.query({}).then(ts => ts.filter(t => (t.url || t.pendingUrl).includes('/open.html')).length));
    const address = name => `chrome-extension://${id}/open.html${name === undefined ? '' : `#${encodeURIComponent(name)}`}`;
    await ask({ action: 'savePreset', presetName: 'Lavoro & casa', layoutData: layoutData(['/mail', 40], ['/board', 2000]) });
    await ask({ action: 'savePreset', presetName: 'Evening', layoutData: layoutData(['/film', 100]) });
    const mine = await make('/mine', [500, 200, 900, 700]);
    await wait(800);

    // ---- The link, as a bookmark opens it ----
    await page.evaluate(url => chrome.tabs.create({ url }).then(() => {}), address('Lavoro & casa'));
    await until(async () => [...await open(), await links()], now => now.includes('/board') && now.at(-1) === 0);
    check('the address of a layout opens it, closes nothing, and its own tab goes away', same(await open(), ['/board', '/mail', '/mine']) && await links() === 0, [await open(), await links()]);
    await page.evaluate(url => chrome.tabs.create({ url }).then(() => {}), address('Lavoro & casa'));
    await until(links, n => n === 0);
    check('a second time nothing opens twice', same(await open(), ['/board', '/mail', '/mine']), await open());

    // ---- A name that is not there ----
    await page.evaluate(url => chrome.tabs.create({ url }).then(() => {}), address('Gone'));
    const stray = await until(() => ctx.pages().find(p => p.url().endsWith('#Gone')), Boolean);
    await until(() => stray.locator('#names button').count(), n => n === 2);
    check('a name that no longer exists is said, with the layouts there are', /"Gone" not found/.test(await stray.locator('#said').textContent()) && same((await stray.locator('#names button').allTextContents()).sort(), ['Evening', 'Lavoro & casa']), await stray.locator('main').innerText());
    await stray.locator('#names button:has-text("Evening")').click();
    await until(open, now => now.includes('/film'));
    check('and one click opens one of them', (await open()).includes('/film'));
    await page.evaluate(url => chrome.tabs.create({ url }).then(() => {}), address('0badc0de'));
    const foreign = await until(() => ctx.pages().find(p => p.url().endsWith('#0badc0de')), Boolean);
    const said = await until(() => foreign.locator('#said').textContent(), text => !/Opening/.test(text));
    check('an address made in another Chrome profile says so', /another Chrome profile/.test(said), said);
    await foreign.close();

    // ---- A web page may not ----
    const web1 = ctx.pages().find(p => p.url().endsWith('/mine'));
    await ask({ action: 'savePreset', presetName: 'Secret', layoutData: layoutData(['/secret', 300]) });
    await web1.evaluate((url) => { const a = document.createElement('a'); a.href = url; document.body.append(a); a.click(); window.open(url); }, address('Secret'));
    await wait(2500);
    check('a web page cannot open a layout', !(await open()).includes('/secret'), await open());

    // ---- The address bar ----
    const suggested = await d.worker().evaluate(() => suggestLayouts('lav'));
    check('"sash lav" suggests the layout, written so that Chrome accepts it', suggested.length === 1 && suggested[0].content === 'Lavoro & casa' && suggested[0].description.startsWith('Lavoro &#38; casa <dim>'), suggested);
    await page.evaluate(() => chrome.tabs.query({}).then(ts => Promise.all(ts.filter(t => /film/.test(t.url)).map(t => chrome.tabs.remove(t.id)))));
    await d.worker().evaluate(() => openFromAddressBar('eve'));
    check('Enter opens the first one', (await until(open, now => now.includes('/film'))).includes('/film'));
    await d.worker().evaluate(() => openFromAddressBar('zzz'));
    // Chrome may open the popup at once, or leave the message for when the user does.
    const told = async () => [((await page.evaluate(() => chrome.storage.session.get('say'))).say || {}).message, ...await Promise.all(ctx.pages().filter(p => p.url().endsWith('/popup.html')).map(p => p.locator('#toast').textContent().catch(() => '')))].join(' ');
    check('a name that is not there is said in the popup', /No layout is called "zzz"/.test(await until(told, text => /zzz/.test(text))), await told());

    // ---- At a set time ----
    const panel = await d.openPage('sidepanel.html', 400, 800);
    const menu = async (name, item) => { await panel.locator(`.preset[data-name="${name}"] details.menu summary`).click(); await panel.locator(`.preset[data-name="${name}"] [role=menuitem]:has-text("${item}")`).click(); };
    await panel.evaluate(() => { navigator.clipboard.writeText = (text) => { window.copied = text; return Promise.resolve(); }; });
    await menu('Evening', 'from elsewhere');
    await until(() => panel.locator('dialog input').count(), n => n > 0);
    const link = await panel.locator('dialog input').first().inputValue();
    check('the link is there to copy, with letters and digits only', new RegExp(`^chrome-extension://${id}/open\\.html#[0-9a-z]{8}$`).test(link), link);
    await panel.click('dialog button:has-text("Copy for the assistant")');
    const briefing = await panel.evaluate(() => window.copied);
    check('an assistant gets every layout with its address', ['Evening', 'Lavoro & casa', 'Secret'].every(name => briefing.includes(`- ${name}: `)) && briefing.includes(link), briefing);
    await panel.keyboard.press('Escape');
    const closeFilm = () => page.evaluate(() => chrome.tabs.query({}).then(ts => Promise.all(ts.filter(t => /film/.test(t.url)).map(t => chrome.tabs.remove(t.id)))));
    await closeFilm();
    await ask({ action: 'renamePreset', presetName: 'Evening', newName: 'Sera' });
    await page.evaluate(url => chrome.tabs.create({ url }).then(() => {}), link);
    check('the link goes on working after the layout has another name', (await until(open, now => now.includes('/film'))).includes('/film'));
    await ask({ action: 'renamePreset', presetName: 'Sera', newName: 'Evening' });
    await wait(500);
    await closeFilm();
    const soon = await panel.evaluate(() => { const at = new Date(Date.now() + 65000); return { at: new Date(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()).getTime(), text: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` }; });
    await menu('Evening', 'set time');
    await panel.fill('dialog input[type=time]', soon.text);
    for (const day of await panel.locator('dialog .day input').all()) await day.check();
    await panel.click('dialog .btn-primary');
    await until(() => panel.locator(`.preset[data-name="Evening"] .badge:has-text("${soon.text}")`).count(), n => n === 1);
    check('a layout with a time shows it', await panel.locator(`.preset[data-name="Evening"] .badge:has-text("${soon.text}")`).count() === 1);
    const alarm = await until(() => page.evaluate(() => chrome.alarms.get('layouts')), Boolean);
    check('and Chrome has been asked to wake the extension then', alarm && alarm.scheduledTime === soon.at, { alarm, soon });
    await d.putWorkerToSleep();
    await until(open, now => now.includes('/film'), 75000, 1000);
    check('it opens by itself at that time, even if the extension was asleep', (await open()).includes('/film') && Date.now() >= soon.at, await open());
    const next = await until(() => page.evaluate(() => chrome.alarms.get('layouts')), a => a && a.scheduledTime > soon.at);
    check('and the next time is tomorrow', next.scheduledTime > Date.now() + 23 * 3600 * 1000, next);

    // ---- Not during a presentation ----
    await page.evaluate(() => chrome.tabs.query({}).then(ts => Promise.all(ts.filter(t => /film/.test(t.url)).map(t => chrome.tabs.remove(t.id)))));
    await move(mine, { state: 'fullscreen' }); await wait(800);
    await d.worker().evaluate(at => onTheHour(at), soon.at);
    const waiting = await page.evaluate(() => chrome.alarms.getAll());
    check('while a window is in full screen it waits', !(await open()).includes('/film') && waiting.some(({ name }) => name === `layouts ${soon.at}`), waiting);
    await move(mine, { state: 'normal' });
    await ask({ action: 'setWhen', presetName: 'Evening', when: null });
    check('without a time there is no alarm', (await until(() => page.evaluate(() => chrome.alarms.get('layouts').then(a => a || null)), a => a === null)) === null);
    check('no error in any page', d.errors.length === 0, d.errors);
  } finally {
    await d.close();
  }
});
