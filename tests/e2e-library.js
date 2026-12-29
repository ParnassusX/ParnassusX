// The Library in real Chrome: the ready-made layouts on the screens connected now, the
// open windows put in their shape, and a layout written in words.
//   node tests/e2e-library.js    (headless: needs no display)
const fs = require('fs');
const path = require('path');
const { EXT_DIR, SHOTS, check, wait, until, same, desk, main } = require('./harness.js');

main('Library', async () => {
  const { templates } = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'library', 'templates.json'), 'utf8'));
  // A laptop with a monitor above it, as Chrome sees it.
  const LAPTOP = { left: 0, top: 0, width: 1536, height: 864 };
  const ABOVE = { left: -190, top: -1080, width: 1920, height: 1080 };
  // Addresses of well-known sites, without the internet: what counts is where they go.
  const d = await desk({ screens: [LAPTOP, ABOVE], args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  try {
    const { make, box, page } = d;
    const make2 = (url, [left, top, width, height]) => page.evaluate(o => chrome.windows.create(o).then(w => w.id), { url, left, top, width, height });
    const open = () => page.evaluate(() => chrome.windows.getAll({ populate: true, windowTypes: ['normal', 'popup'] }).then(ws => ws.filter(w => !w.tabs.some(t => (t.url || t.pendingUrl || '').startsWith('chrome'))).map(w => ({ id: w.id, type: w.type, box: [w.left, w.top, w.width, w.height], urls: w.tabs.map(t => t.url || t.pendingUrl) }))));
    const at = async host => ((await open()).find(win => win.urls.some(url => (url || '').includes(host))) || {}).box;
    const panel = await d.openPage('sidepanel.html', 400, 900);
    await panel.click('#tab-library');
    await until(() => panel.locator('.library-card[data-id]').count(), n => n > 0);

    // ---- What is shown, and in which order ----
    const groups = await panel.locator('#library-list > h2').allTextContents();
    check('the screens connected now are named', /Laptop \+ Monitor/.test(groups[0]), groups);
    const first = panel.locator('#library-list > .library-grid').first();
    const badges = await first.locator('.badge').allTextContents();
    check('those made for them come first', badges.length >= 2 && badges.every(text => /^Laptop \+ (Large m|M)onitor$/.test(text)), badges);
    check('all the others are there too', await panel.locator('.library-card[data-id]').count() === templates.length);
    const drawing = await first.locator('.preview').first().evaluate(svg => [...svg.querySelectorAll('.screen')].map(r => [Number(r.getAttribute('y')), Number(r.getAttribute('height'))]));
    check('drawn on the real screens, the monitor above the laptop', drawing.length === 2 && Math.abs(drawing[0][0] - drawing[1][0]) > 20, drawing);
    const search = async (text) => { await panel.fill('#job', text); await wait(400); return panel.locator('.library-card[data-id]').evaluateAll(cards => cards.map(card => card.dataset.id)); };
    const trading = await search('trading');
    check('they can be searched by kind of work', templates.filter(({ job }) => job === 'trading').every(({ id }) => trading.includes(id)) && trading.length < 12, trading);
    const excel = await search('excel');
    check('by site', excel.length > 0 && excel.every(id => /excel/i.test(JSON.stringify(templates.find(template => template.id === id)))), excel);
    const three = await search('three monitor');
    check('by the number of screens', templates.filter(({ screens }) => screens.length === 3).every(({ id }) => three.includes(id)) && three.length < 10, three);
    check('and what is not there is said', (await search('zorglub')).length === 0 && /Nothing matches "zorglub"/.test(await panel.locator('#library-list').innerText()));
    await search('');
    await until(() => panel.locator('.library-card[data-id]').count(), n => n === templates.length);

    // ---- The open windows in that shape ----
    for (const id of await page.evaluate(() => chrome.windows.getAll({ windowTypes: ['normal'] }).then(ws => ws.map(w => w.id)))) await page.evaluate(w => chrome.windows.remove(w), id);
    const mail = await make2('https://mail.google.com/', [100, 100, 700, 500]);
    const docs = await make2('https://docs.google.com/document/u/0/', [200, 150, 700, 500]);
    const other = await make('/other', [300, 200, 700, 500]);
    await until(open, all => all.length === 3 && all.every(win => win.urls.every(Boolean)));
    const before = await open();
    const card = panel.locator('.library-card[data-id="interview"]');
    await card.locator('summary').click();
    check('a click says what goes in each window', await card.locator('.legend li').count() === 4 && /Google Docs/.test(await card.locator('.legend').innerText()), await card.innerText());
    await card.getByRole('button', { name: /^Arrange my windows/ }).click();
    const said = await until(() => panel.locator('#toast').innerText(), text => /In place/.test(text));
    const now = await open();
    check('the windows go into the shape', now.length === 3 && now.filter((win, i) => !same(win.box, before.find(b => b.id === win.id).box)).length === 3, { said, now });
    const area = await page.evaluate(() => chrome.system.display.getInfo().then(all => all.map(({ workArea }) => workArea)));
    const above = area.find(({ top }) => top < 0);
    check('each where its kind of page belongs: the document where the questions are', same(await box(docs), [above.left + Math.round(0.46 * above.width), above.top, above.left + above.width - (above.left + Math.round(0.46 * above.width)), Math.round(0.6 * above.height)]), { docs: await box(docs), above });
    await panel.locator('#toast button').click();
    await until(open, all => all.every(win => same(win.box, before.find(b => b.id === win.id).box)));
    check('Undo puts them back', (await open()).every(win => same(win.box, before.find(b => b.id === win.id).box)), await open());
    check('no page was opened or closed', (await open()).length === 3);

    // ---- Added to the layouts ----
    await card.getByRole('button', { name: /^Add/ }).click();
    await until(() => panel.locator('#toast').innerText(), text => /Added/.test(text));
    const layouts = (await d.ask({ action: 'getPresets' })).presets;
    const interview = layouts['Interview: face and CV'];
    check('added, it is a layout for these screens', Boolean(interview) && !interview.reference && interview.displays.length === 2 && interview.windows.length === 4, Object.keys(layouts));
    const elsewhere = panel.locator('.library-others').last().locator('.library-card').first();
    await panel.locator('.library-others > summary').last().click();
    const name = await elsewhere.locator('h3').textContent();
    await elsewhere.locator('summary').click();
    check('one for other screens can only be added', await elsewhere.getByRole('button').count() === 1);
    await elsewhere.getByRole('button').click();
    await until(async () => (await d.ask({ action: 'getPresets' })).presets[name], Boolean);
    check('and is kept as it was drawn, to be scaled', (await d.ask({ action: 'getPresets' })).presets[name].reference === true);

    // ---- In words ----
    const write = async (text) => { await panel.fill('#sentence', text); await panel.press('#sentence', 'Enter'); await wait(500); };
    await write('what a nice day');
    check('what is no layout is not guessed, and examples are offered', await panel.locator('#drawing').count() === 0 && await panel.locator('#drawn .chip').count() === 3, await panel.locator('#drawn').innerText());
    await panel.locator('#drawn .chip').first().click();
    await until(() => panel.locator('#drawing').count(), n => n === 1);
    check('an example can be tried with a click', await panel.locator('#drawing .win').count() === 2);
    const untouched = await open();
    await write('gmail on the right and whatsapp on the left on the laptop, tradingview full screen on the monitor above');
    check('it is drawn before anything moves', await panel.locator('#drawing .win').count() === 3 && same(await open(), untouched), await panel.locator('#drawn').innerText());
    if (SHOTS) await panel.screenshot({ path: path.join(SHOTS, 'library-words.png') });
    await panel.click('#open-drawing');
    await until(() => at('tradingview.com'), Boolean);
    await until(() => at('web.whatsapp.com'), Boolean);
    await until(() => box(mail), b => b && b[0] === 768);
    const laptop = area.find(({ top }) => top === 0);
    check('the open page moves, the missing ones open, each on its screen',
      same(await box(mail), [768, 0, 768, laptop.height]) && same(await at('web.whatsapp.com'), [0, 0, 768, laptop.height]) && same(await at('tradingview.com'), [above.left, above.top, above.width, above.height]), await open());
    check('Gmail is not opened a second time', (await open()).filter(win => win.urls.some(url => url.includes('mail.google.com'))).length === 1);
    await d.ask({ action: 'undoLastApply' });
    await until(open, all => all.length === 3);
    check('and Undo takes it all back', (await open()).length === 3 && same(await box(mail), [100, 100, 700, 500]), await open());

    await write('three windows side by side');
    await panel.click('#open-drawing');
    await until(() => box(other), b => b && b[1] === 0);
    const side = (await open()).map(win => win.box).sort((a, b) => a[0] - b[0]);
    check('without names it arranges what is open', side.length === 3 && side.every(([, top, width]) => top === 0 && Math.abs(width - 512) <= 1), side);

    await write('gmail on the left and the zorglub on the right');
    check('what it does not know is said, and its place stays free', /zorglub/.test(await panel.locator('#drawing').innerText()) && await panel.locator('#drawing .win.program').count() === 1, await panel.locator('#drawing').innerText());
    await panel.click('#add-drawing');
    await until(() => panel.locator('#toast').innerText(), text => /Added/.test(text));
    check('a drawing can be kept as a layout', Boolean((await d.ask({ action: 'getPresets' })).presets.Gmail), Object.keys((await d.ask({ action: 'getPresets' })).presets));
    await write('ogni mattina la posta a sinistra e il calendario a destra');
    await panel.click('#automatic-drawing');
    const linkedTo = await until(async () => { const { setups, current } = await d.ask({ action: 'getScreens' }); return setups.find(setup => setup.key === current); }, setup => setup.then === 'layout');
    check('"every morning" becomes a layout that opens automatically on these screens', linkedTo.then === 'layout' && Boolean((await d.ask({ action: 'getPresets' })).presets[linkedTo.layout]), linkedTo);
    await d.ask({ action: 'setSetupAction', key: linkedTo.key, then: 'restore' });
    check('no errors on the pages', d.errors.length === 0, d.errors);
  } finally { await d.close(); }
});
