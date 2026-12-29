// What a hostile web page or a poisoned backup could try, in real Chrome: code in
// a page title, dangerous addresses, a window as large as a city, and the
// extension itself trying to reach a server.
//   node tests/e2e-safety.js    (headless: needs no display)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { check, wait, until, desk, temporaryFolder, main } = require('./harness.js');

const CODE = '"><img src=x onerror="document.documentElement.dataset.hacked=1"><script>document.documentElement.dataset.hacked=1</script>';

main('Safety', async () => {
  const asked = [];
  const site = http.createServer((req, res) => {
    asked.push(req.url);
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><title>${CODE.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title><p>A page with code in its title`);
  });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${site.address().port}`;
  const d = await desk();
  try {
    const panel = await d.openPage('sidepanel.html', 420, 900);
    const clean = async page => page.evaluate(() => !document.documentElement.dataset.hacked && document.querySelectorAll('img[src="x"], script:not([src])').length === 0);

    // ---- A web page with code in its title, then a layout with code in its name ----
    await d.page.evaluate(url => chrome.windows.create({ url, left: 100, top: 100, width: 900, height: 700 }), base + '/%3Cimg%20src=x%20onerror=alert(1)%3E');
    await until(() => d.page.evaluate(() => chrome.tabs.query({}).then(ts => ts.some(t => t.title.includes('onerror')))), Boolean);
    const saved = await d.ask({ action: 'saveCurrentLayout', presetName: `Evil ${CODE}`.slice(0, 100) });
    check('a layout with code in its name and in the titles of its pages can be saved', saved.success === true, saved);
    await until(() => panel.locator('.preset-name').count(), n => n === 1);
    for (const open of await panel.locator('details summary, .preset [aria-expanded="false"]').all()) await open.click({ timeout: 1000 }).catch(() => {});
    await wait(400);
    check('the panel shows it as text and runs none of it', await clean(panel) && (await panel.locator('.preset-name').first().textContent()).includes('<img'), await panel.locator('.preset-name').first().textContent());
    await d.page.reload(); await wait(500);
    check('so does the popup', await clean(d.page) && (await d.page.locator('body').innerText()).includes('<img'));

    // ---- A poisoned backup, through the real file picker ----
    const file = path.join(temporaryFolder('wlm-backup-'), 'backup.json');
    const window = (url, at = {}) => ({ left: 0, top: 0, width: 800, height: 600, ...at, tabs: [{ url, title: CODE, active: true }] });
    // Written by hand: JSON.stringify would leave __proto__ out.
    fs.writeFileSync(file, `{"__proto__": ${JSON.stringify({ windows: [window(base + '/a')], displays: [] })}, ` + JSON.stringify({
      'Only bad addresses': { windows: ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'chrome://settings', 'view-source:https://x.test'].map(url => window(url)), displays: [] },
      'One good page': { windows: [window('javascript:alert(1)'), window(base + '/good', { left: 1e308, top: -1e308, width: 1e9, height: 5 })], displays: [{ id: { toString: 1 }, bounds: { left: 0, top: 0, width: 1e308, height: 1 } }] },
    }).slice(1));
    await panel.click('#tab-settings');
    await panel.setInputFiles('#import-file', file);
    await panel.click('#import');
    const names = await until(() => d.ask({ action: 'getPresets' }).then(r => Object.keys(r.presets)), list => list.includes('One good page'));
    check('only the layout with a web page gets in', names.length === 2 && !names.includes('Only bad addresses') && !names.includes('__proto__'), names);
    const before = new Set((await d.windows()).keys());
    const applied = await d.ask({ action: 'applyPreset', presetName: 'One good page' });
    const opened = await until(async () => [...(await d.windows()).values()].filter(w => !before.has(w.id)), list => list.length > 0);
    const [w] = opened;
    check('applying it opens that page only, inside the screens', applied.success && opened.length === 1 && w.left >= 0 && w.top >= 0 && w.left + w.width <= 4480 && w.top + w.height <= 1440, { applied, opened: opened.map(o => [o.left, o.top, o.width, o.height]) });
    check('nothing in the panel has run', await clean(panel));

    // ---- Chrome itself keeps the extension from contacting anyone ----
    const from = asked.length;
    const reach = url => fetch(url).then(() => 'reached', () => 'refused');
    const answers = [await d.page.evaluate(reach, base + '/leak-from-page'), await d.worker().evaluate(reach, base + '/leak-from-worker')];
    check('neither its pages nor its worker can reach a server', answers.every(a => a === 'refused') && !asked.slice(from).some(url => url.includes('leak')), { answers, asked: asked.slice(from) });

    // ---- A web page cannot give it orders ----
    const web = await d.ctx.newPage();
    await web.goto(base + '/page');
    const order = await web.evaluate(id => (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage ? 'no way to talk to it' : new Promise(resolve => chrome.runtime.sendMessage(id, { action: 'getPresets' }, answer => resolve(answer ? 'answered' : 'no answer')))), d.id);
    check('a web page cannot talk to it', order !== 'answered', order);
    const file2 = await web.evaluate(id => fetch(`chrome-extension://${id}/library/templates.json`).then(() => 'read', () => 'refused'), d.id);
    check('nor read its files, so it cannot tell that it is installed', file2 === 'refused', file2);
    const errors = d.errors.filter(text => !/leak-from|Content Security Policy|Failed to fetch/i.test(text)); // the attempts above
    check('no other error', errors.length === 0, errors);
  } finally { await d.close(); site.close(); }
});
