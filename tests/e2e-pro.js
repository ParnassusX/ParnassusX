// The way to a paid licence, clicked through in real Chrome: trial, end of the
// trial, wrong key, refunded key, good key. A local server stands in for Gumroad.
//   node tests/e2e-pro.js    (headless: needs no display)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { DESK, SHOTS, check, wait, until, same, desk, extensionCopy, main } = require('./harness.js');

const GOOD = '85DB562A-C11D4B06-A2335A6B-8C079166';
const REFUNDED = 'REFUNDED-00000000-00000000-00000000';
const DAY = 24 * 60 * 60 * 1000;

main('Pro', async () => {
  const requests = [];
  const gumroad = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const sent = Object.fromEntries(new URLSearchParams(body));
      if (!/^\/(buy|favicon)/.test(req.url)) requests.push({ method: req.method, url: req.url, sent }); // those two are the browser's
      const known = { [GOOD]: { refunded: false, disputed: false }, [REFUNDED]: { refunded: true } }[sent.license_key];
      res.writeHead(known ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(known ? { success: true, uses: 1, purchase: known } : { success: false, message: 'That license does not exist for the provided product.' }));
    });
  });
  await new Promise(resolve => gumroad.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${gumroad.address().port}`;

  const extension = extensionCopy({
    'lib/config.js': text => text.replace(/checkoutUrl: '[^']*'/, `checkoutUrl: '${address}/buy'`).replace(/productId: '[^']*'/, "productId: 'test-product=='").replace(/verifyUrl: '[^']*'/, `verifyUrl: '${address}/v2/licenses/verify'`)
      .replace(/siteUrl: '[^']*'/, `siteUrl: '${address}/buy/site/'`).replace(/contactEmail: '[^']*'/, "contactEmail: 'help@example.com'"),
    'manifest.json': text => JSON.stringify({ ...JSON.parse(text), host_permissions: ['http://127.0.0.1/*'], content_security_policy: { extension_pages: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' ${address}` } }),
  });
  const d = await desk({ extension });
  try {
    const { move, make, box, monitors, memory, screens, settled, page } = d;
    const sync = keys => page.evaluate(k => chrome.storage.sync.get(k), keys);
    const panel = await d.openPage('sidepanel.html', 400, 900);
    const card = panel.locator('#pro-card');
    const docs = await make('/docs', [2000, 100, 1200, 900]);
    await until(memory, m => m && m.current && Object.values(m.setups[m.current].places).some(p => p.left === 2000));
    const redock = async () => {
      await monitors.unplug(DESK.left);
      await move(docs, { left: 60, top: 40, width: 1200, height: 900 });
      await settled(1);
      await monitors.plug(DESK);
    };

    // ---- Before and during the trial ----
    await panel.click('#tab-screens');
    await until(() => card.textContent(), text => /free to try/.test(text));
    check('before the first put-back the card explains the trial and the price', /14 days/.test(await card.textContent()) && /\$15/.test(await card.textContent()), await card.textContent());
    check('the days have not started to count', !(await sync('trialStartedAt')).trialStartedAt);
    await d.ask({ action: 'setScreenMode', mode: 'ask' });
    await redock();
    await settled(2, s => s.offer);
    await d.ask({ action: 'putBack' });
    await until(() => box(docs), b => same(b, [2000, 100, 1200, 900]));
    check('putting windows back with a click, which is free, does not start them either', same(await box(docs), [2000, 100, 1200, 900]) && !(await sync('trialStartedAt')).trialStartedAt, { box: await box(docs), ...await sync('trialStartedAt') });
    await d.ask({ action: 'setScreenMode', mode: 'auto' });
    await wait(1100);
    await redock();
    await until(() => box(docs), b => same(b, [2000, 100, 1200, 900]));
    check('windows go back by themselves during the trial', same(await box(docs), [2000, 100, 1200, 900]), await box(docs));
    const started = await until(() => sync('trialStartedAt'), s => s.trialStartedAt);
    check('the first automatic put-back starts the trial', Date.now() - started.trialStartedAt < 60000, started);
    await settled(2, s => s.done);
    const shot = async (name, target) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await target.screenshot({ path: path.join(SHOTS, `pro-${name}.png`) }); } };
    await page.reload(); await wait(500);
    check('the popup says what happened and how long the trial lasts', /1 window/.test(await page.locator('#screens-card').textContent()) && /14 days left/.test(await page.locator('#screens-card').textContent()), await page.locator('#screens-card').textContent());
    await shot('trial-popup', page);

    // ---- The trial ends ----
    await page.evaluate(at => chrome.storage.sync.set({ trialStartedAt: at }), Date.now() - 15 * DAY);
    await wait(1100);
    await redock();
    const { offer } = await settled(2, s => s.offer);
    check('after the trial nothing moves by itself, the icon offers it', offer && offer.count === 1 && same(await box(docs), [60, 40, 1200, 900]) && (await d.badge()) === '1', { offer, badge: await d.badge() });
    await page.reload(); await wait(500);
    check('the popup says what Pro would do, with the price', /Pro does this for you.*\$15/.test(await page.locator('#screens-note').textContent()), await page.locator('#screens-note').textContent());
    await shot('ended-popup', page);
    await page.locator('#screens-actions button:has-text("Put back")').click();
    check('one click still puts the windows back, for free', same(await until(() => box(docs), b => same(b, [2000, 100, 1200, 900])), [2000, 100, 1200, 900]), await box(docs));

    // ---- Buying ----
    await panel.click('#tab-presets'); await panel.click('#tab-screens');
    await until(() => card.textContent(), text => /trial is over/.test(text));
    check('the card says the seller, the refund and that it is one payment', /One payment/.test(await card.textContent()) && /14 days/.test(await card.textContent()) && /Gumroad/.test(await card.textContent()));
    await shot('ended-panel', panel);
    await panel.click('#buy');
    const shop = await until(() => page.evaluate(url => chrome.tabs.query({}).then(ts => ts.some(t => (t.pendingUrl || t.url) === url)), `${address}/buy`), Boolean);
    check('"Get Pro" opens the Gumroad page', shop === true);

    // ---- Keys ----
    const type = async (key) => { await panel.fill('dialog input', key); await panel.click('dialog .btn-primary'); };
    const error = () => panel.locator('dialog .field-error').textContent();
    await panel.click('#enter-key');
    await type('what?');
    check('junk is refused without asking Gumroad', /does not look like/.test(await until(error, Boolean)) && requests.length === 0, await error());
    await type('00000000-00000000-00000000-00000000');
    check('an unknown key is explained, and the dialog keeps it', /not recognised/.test(await until(error, text => /recognised/.test(text))) && (await panel.inputValue('dialog input')).startsWith('0000'), await error());
    await type(REFUNDED);
    check('a refunded key is refused', /refunded/.test(await until(error, text => /refunded/.test(text))), await error());
    await type(`  ${GOOD.toLowerCase()} `);
    await until(() => panel.locator('dialog').count(), n => n === 0);
    check('a good key activates Pro', /Pro is active/.test(await until(() => card.textContent(), text => /active/.test(text))), await card.textContent());
    check('Gumroad got the product and the key, nothing else', requests.length === 3 && requests.every(r => r.method === 'POST' && r.url === '/v2/licenses/verify' && same(Object.keys(r.sent).sort(), ['increment_uses_count', 'license_key', 'product_id'])), requests);
    await shot('active-panel', panel);

    // ---- What was paid for ----
    await wait(1100);
    await redock();
    check('with Pro the windows go back by themselves again', same(await until(() => box(docs), b => same(b, [2000, 100, 1200, 900])), [2000, 100, 1200, 900]), await box(docs));
    await settled(2, s => s.done);
    check('no further request is ever made', requests.length === 3, requests.length);
    await panel.click('#remove-key');
    check('the key can be taken off this browser', /trial is over/.test(await until(() => card.textContent(), text => /trial is over/.test(text))));
    await panel.click('#tab-settings');
    const links = await panel.locator('#about a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    check('the settings lead to privacy, terms and the seller', links.length === 3 && links[0] === `${address}/buy/site/privacy.html` && links[1] === `${address}/buy/site/terms.html` && links[2].startsWith('mailto:help@example.com'), links);
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); gumroad.close(); }
});
