// The day the extension gets a price, for someone who already had it: the same
// Chrome profile, first with the free version, then with the update that sells.
//   node tests/e2e-early.js    (headless: needs no display)
const fs = require('fs');
const path = require('path');
const { DESK, check, wait, until, same, desk, extensionCopy, temporaryFolder, main } = require('./harness.js');

const PLACE = [2000, 100, 1200, 900];
const PRICE = /\$\d|Gumroad|trial/i;

main('Early users', async () => {
  const extension = extensionCopy({
    'lib/config.js': text => text.replace(/checkoutUrl: '[^']*'/, "checkoutUrl: ''").replace(/productId: '[^']*'/, "productId: ''"),
  });
  const profile = temporaryFolder('wlm-profile-');
  const edit = (file, change) => { const full = path.join(extension, file); fs.writeFileSync(full, change(fs.readFileSync(full, 'utf8'))); };
  const texts = async (d) => {
    const panel = await d.openPage('sidepanel.html', 400, 900);
    await panel.click('#tab-screens');
    const card = await until(() => panel.locator('#pro-card').textContent(), Boolean);
    const welcome = await d.openPage('welcome.html', 700, 900);
    const note = await until(() => welcome.locator('#cost-note').textContent(), Boolean, 1500);
    await d.page.reload(); await wait(500);
    return { panel, card, note, popup: await d.page.locator('body').innerText() };
  };
  const goneAndBack = async (d, id) => {
    await d.monitors.unplug(DESK.left);
    await d.move(id, { left: 60, top: 40, width: 1200, height: 900 });
    await d.settled(1);
    await d.monitors.plug(DESK);
    return until(() => d.box(id), b => same(b, PLACE));
  };
  const sync = d => d.page.evaluate(() => chrome.storage.sync.get(null));

  // ---- Before there is a price ----
  let d = await desk({ extension, profile });
  try {
    check('whoever installs it now is marked as an early user', (await until(() => sync(d), s => s.early)).early === true, await sync(d));
    const seen = await texts(d);
    check('the Pro card says that it stays free', /Early access/.test(seen.card) && /stays free for you/.test(seen.card), seen.card);
    check('so does the welcome page', /stays free for you/.test(seen.note), seen.note);
    check('no price is shown anywhere', ![seen.card, seen.note, seen.popup].some(text => PRICE.test(text)), seen);

    // ---- The update that sells ----
    // The extension has to reload, as it does in a real update. Changing the
    // files of an unpacked extension and starting Chrome again is not enough:
    // Chrome keeps running the worker it already knows.
    edit('lib/config.js', text => text.replace("checkoutUrl: ''", "checkoutUrl: 'https://shop.test/pro'").replace("productId: ''", "productId: 'p=='"));
    edit('manifest.json', text => JSON.stringify({ ...JSON.parse(text), version: '99.0' }));
    const old = d.worker();
    await d.page.evaluate(() => chrome.runtime.reload()).catch(() => {});
    await until(d.worker, worker => worker && worker !== old);
  } finally { await d.close(); }

  d = await desk({ extension, profile });
  try {
    const running = await d.worker().evaluate(() => chrome.runtime.getManifest().version + WLM_CONFIG.productId);
    check('the update is running', running === '99.0p==', running);
    const { pro } = await d.screens();
    check('an early user keeps the automatic part', pro.tier === 'gift' && pro.automatic === true, pro);
    const docs = await d.make('/docs', PLACE);
    await until(d.memory, m => m && m.current && Object.values(m.setups[m.current].places).some(p => p.left === PLACE[0]));
    const back = await goneAndBack(d, docs);
    check('windows still go back by themselves', same(back, PLACE), back);
    await d.settled(2, s => s.done);
    check('no trial starts to count', !(await sync(d)).trialStartedAt, await sync(d));
    const seen = await texts(d);
    check('the Pro card says why everything is unlocked', /since early access/.test(seen.card) && /for free/.test(seen.card), seen.card);
    check('nobody asks an early user for money', ![seen.card, seen.note, seen.popup].some(text => PRICE.test(text)) && await seen.panel.locator('#buy').count() === 0, seen);
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); }
});
