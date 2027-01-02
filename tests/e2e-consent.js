// The first minutes after the installation: until the user has agreed to what is
// remembered nothing is stored, nothing is moved and nothing is answered. One
// click, on any of the pages, starts everything.
//   node tests/e2e-consent.js    (headless: needs no display)
const { DESK, check, wait, until, same, desk, main } = require('./harness.js');

// With HEADED=1 there is only the screen of the computer, and it may be small.
const MONITORS = process.env.HEADED !== '1';
const PLACE = MONITORS ? [2100, 120, 1100, 850] : [90, 60, 700, 520];
const ELSEWHERE = [40, 40, 600, 480];
const bounds = ([left, top, width, height]) => ({ left, top, width, height });

main('First run', async () => {
  let d = await desk({ agreed: false });
  const stored = () => d.page.evaluate(async () => ({ ...await chrome.storage.local.get(null), ...await chrome.storage.sync.get(null) }));
  const welcomePages = () => d.ctx.pages().filter(p => p.url().endsWith('/welcome.html'));
  const asks = async page => (await page.locator('#agree').isVisible()) && page.evaluate(() => [...document.querySelectorAll('main > *')].filter(el => el.checkVisibility()).map(el => el.className.split(' ').pop()).join());
  try {
    const [welcome] = await until(welcomePages, list => list.length > 0);
    check('the welcome page opens by itself', Boolean(welcome));
    await until(() => asks(welcome), Boolean);
    check('it shows what is remembered and nothing else', await asks(welcome) === 'hero,notice', await asks(welcome));
    const words = await welcome.locator('.notice').innerText();
    check('it says what, why and where, and links to the privacy policy', ['position and size', 'recognise a window', 'addresses and titles', 'stays on this computer', 'nothing is sent'].every(part => words.includes(part))
      && /^https:.*\/privacy\.html$/.test(await welcome.locator('.notice a').getAttribute('href')), words);
    await welcome.setViewportSize({ width: 1366, height: 640 });
    const button = await welcome.locator('#agree').boundingBox();
    check('the answer is in sight on a small screen', button.y + button.height < 640, button);
    check('the popup asks the same', await asks(d.page) === 'header,notice', await asks(d.page));
    const panel = await d.openPage('sidepanel.html', 400, 800);
    check('and so does the side panel', await asks(panel) === 'header,notice', await asks(panel));

    // ---- Life goes on without an answer ----
    const docs = await d.make('/docs', PLACE);
    await d.move(docs, { left: PLACE[0] + 50 });
    if (MONITORS) await d.monitors.unplug(DESK.left);
    await d.move(docs, bounds(ELSEWHERE));
    await wait(2500);
    if (MONITORS) await d.monitors.plug(DESK);
    await wait(3500);
    check('screens come and go: no window is moved', same(await d.box(docs), ELSEWHERE), await d.box(docs));
    const refused = await Promise.all(['getScreens', 'getPresets', 'captureLayout', 'getDisplays', 'getLastSession'].map(action => d.ask({ action })));
    refused.push(await d.ask({ action: 'saveCurrentLayout', presetName: 'Too early' }), await d.ask({ action: 'setScreenMode', mode: 'auto' }));
    check('nothing is answered', refused.every(r => r.status === 'error' && /agree/.test(r.message) && Object.keys(r).length === 3), refused);
    // Vivaldi says that it is Chrome. Its start page is at an address of its own.
    const startPage = async () => { const page = await d.ctx.newPage(); await page.goto('chrome://vivaldi-webui/startpage').catch(() => {}); return page; };
    const called = async () => { const page = await d.openPage('sidepanel.html', 400, 800); await page.locator('#agree, #capture').first().waitFor(); const words = await page.evaluate(() => `${I18N.browser()}: ${document.getElementById('auto-hint').textContent}`); await page.close(); return words; };
    const chrome = await called();
    const vivaldi = await startPage();
    const then = await called();
    if (!process.env.BROWSER) check('Vivaldi is called by its name', /^Chrome: .* Chrome/.test(chrome) && /^Vivaldi: .* Vivaldi/.test(then) && !/Chrome/.test(then), { chrome, then });
    else check('the texts have the name of the browser', chrome.split(': ')[0].toLowerCase() === process.env.BROWSER && then === chrome && !/Chrome/.test(chrome), { chrome, then });
    await vivaldi.close();
    check('nothing at all has been stored', same(await stored(), {}), await stored());
    check('the icon says that something is waiting', await d.badge() === '!', await d.badge());

    // ---- Chrome starts again ----
    // To Chrome an extension loaded from a folder is new at every start, so here
    // the welcome page opens again. One from the store is not (docs/READINESS.md).
    const { userData } = d;
    await d.ctx.close();
    d = await desk({ profile: userData, agreed: false });
    await wait(4000);
    check('after a restart it still waits', same(await stored(), {}) && await d.badge() === '!', { stored: await stored(), badge: await d.badge() });
    for (const page of welcomePages()) await page.close();
    await d.worker().evaluate(() => chrome.commands.onCommand.dispatch('apply-preset-1'));
    const [again] = await until(welcomePages, list => list.length > 0);
    check('a keyboard shortcut asks the question', Boolean(again));

    // ---- One click ----
    const window = await d.make('/docs', PLACE);
    const second = await d.openPage('sidepanel.html', 400, 800);
    await d.page.locator('#agree').click();
    const memory = await until(d.memory, m => m && m.current && Object.values(m.setups[m.current].places).some(p => p.left === PLACE[0]));
    check('the windows open now are remembered at once', Boolean(memory && Object.values(memory.setups[memory.current].places).some(p => same([p.left, p.top, p.width, p.height], PLACE))), memory);
    check('the other pages go on by themselves', await until(() => again.locator('#automatic').isVisible(), Boolean) && await until(() => second.locator('#capture').isVisible(), Boolean) && await until(() => d.page.locator('#name').isVisible(), Boolean));
    if (MONITORS) check('who has two screens is not told where to start with one', await again.locator('#one-screen').isHidden());
    check('no page asks any more', (await Promise.all([again, second, d.page].map(p => p.locator('.notice').count()))).every(n => n === 0));
    const after = await stored();
    check('the answer is kept with its date, and the user counts as an early one', after.consent.notice === 1 && Date.now() - after.consent.at < 60000 && after.early === true, after.consent);
    check('the icon is quiet', await d.badge() === '', await d.badge());
    if (MONITORS) {
      await d.monitors.unplug(DESK.left);
      await d.move(window, bounds(ELSEWHERE));
      await d.settled(1);
      await d.monitors.plug(DESK);
      const back = await until(() => d.box(window), b => same(b, PLACE));
      check('and it works: the window goes back to its place', same(back, PLACE), back);
    }

    // ---- Never asked twice ----
    await startPage(); await called();
    await d.ctx.close();
    d = await desk({ profile: userData, agreed: false });
    await wait(1000);
    check('after a restart nobody is asked again', await d.page.locator('#name').isVisible() && await d.page.locator('.notice').count() === 0 && (await stored()).consent.at === after.consent.at);
    if (!process.env.BROWSER) check('and Vivaldi is still Vivaldi, without its start page', await d.page.evaluate(() => I18N.browser()) === 'Vivaldi', await stored());
    // This Chrome has not reopened its windows, and nobody has pinned the icon that says so.
    const [says] = await until(welcomePages, list => list.length > 0);
    if (process.env.BROWSER !== 'brave') check('the first time Chrome starts without its windows, a page says it', Boolean(says) && await until(() => says.locator('#missing').isVisible(), Boolean) && await says.locator('.notice').count() === 0, { missing: (await d.ask({ action: 'getScreens' })).missing, pages: d.ctx.pages().map(p => p.url()) });
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); }
});
