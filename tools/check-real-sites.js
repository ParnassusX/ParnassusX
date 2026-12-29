// The ready-made layouts on the real sites, without an account: where does each
// address lead, does a second click or docking again open anything twice, does Undo
// close it all? Needs the internet and Playwright.
//   node tools/check-real-sites.js [id of a layout ...]
const fs = require('fs');
const path = require('path');
const { DESK, check, wait, until, desk, main } = require('../tests/harness.js');

const library = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library', 'presets.json'), 'utf8')).presets;
const chosen = process.argv.slice(2);

main('Ready-made layouts on the real sites', async () => {
  for (const { id, name, layout } of library.filter(item => !chosen.length || chosen.includes(item.id))) {
    const d = await desk();
    try {
      const open = () => d.page.evaluate(() => chrome.windows.getAll({ populate: true }).then(ws => ws.flatMap(w => w.tabs).map(t => ({ url: t.url, pending: t.pendingUrl, status: t.status })).filter(t => /^https?:/.test(t.url || t.pending || ''))));
      const wanted = layout.windows.flatMap(win => win.tabs.map(tab => tab.url));
      await d.ask({ action: 'installPreset', presetName: name, layoutData: layout });
      await d.ask({ action: 'applyPreset', presetName: name });
      await until(open, tabs => tabs.length === wanted.length && tabs.every(t => t.url && t.status === 'complete'), 25000, 500);
      await wait(6000);
      const landed = (await open()).map(t => t.url || `(${t.pending})`);
      console.log(`${name}\n  asked  ${wanted.join('\n         ')}\n  got    ${landed.map(url => url.slice(0, 110)).join('\n         ')}`);
      const again = await d.ask({ action: 'applyPreset', presetName: name });
      await wait(1500);
      check(`${id}: a second click opens nothing twice`, (await open()).length === wanted.length, { message: again.message, open: (await open()).map(t => t.url || t.pending) });

      const key = (await d.settled(2)).current;
      await d.ask({ action: 'setSetupAction', key, then: 'layout', layout: name });
      await d.monitors.unplug(DESK.left); await d.settled(1); await wait(1300);
      await d.monitors.plug(DESK); await wait(7000);
      check(`${id}: docked again, still one of each`, (await open()).length === wanted.length, (await open()).map(t => t.url || t.pending));
      const before = await open();
      const undone = await d.ask({ action: 'undoLastApply' });
      await wait(1000);
      check(`${id}: Undo closes all of it`, (await open()).length === 0, { message: undone.message, left: await open(), busy: before.filter(t => t.pending) });
    } finally { await d.close(); }
  }
});
