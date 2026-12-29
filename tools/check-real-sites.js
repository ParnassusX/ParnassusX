// The pages of the ready-made layouts on the real sites, without an account: where
// does each address lead, does a second click or docking again open anything twice,
// does Undo close it all? The addresses are tried a few at a time, each group in
// its own browser. Needs the internet and Playwright.
//   node tools/check-real-sites.js [part of an address ...]
const { DESK, check, wait, until, desk, main } = require('../tests/harness.js');
const { templates } = require('../library/templates.json');

const TOGETHER = 6; // pages in one layout
const AT_ONCE = 4; // browsers
const chosen = process.argv.slice(2);
const addresses = [...new Set(templates.flatMap(({ windows }) => windows.flatMap(win => win.pages.map(({ url }) => url))))]
  .filter(url => !chosen.length || chosen.some(part => url.includes(part)));

async function tryOut(name, wanted) {
  const layout = {
    windows: wanted.map((url, i) => ({ left: 40 * i, top: 40 * i, width: 900, height: 700, displayId: '1', tabs: [{ url, title: url, active: true }] })),
    displays: [{ id: '1', isPrimary: true, bounds: { left: 0, top: 0, width: 1920, height: 1080 } }],
  };
  const d = await desk();
  try {
    const open = () => d.page.evaluate(() => chrome.windows.getAll({ populate: true }).then(ws => ws.flatMap(w => w.tabs).map(t => ({ url: t.url, pending: t.pendingUrl, status: t.status })).filter(t => /^https?:/.test(t.url || t.pending || ''))));
    await d.ask({ action: 'savePreset', presetName: name, layoutData: layout });
    await d.ask({ action: 'applyPreset', presetName: name });
    await until(open, tabs => tabs.length === wanted.length && tabs.every(t => t.url && t.status === 'complete'), 25000, 500);
    await wait(6000);
    const landed = (await open()).map(t => t.url || `(${t.pending})`);
    console.log(`${name}\n  asked  ${wanted.join('\n         ')}\n  got    ${landed.map(url => url.slice(0, 110)).join('\n         ')}`);
    const again = await d.ask({ action: 'applyPreset', presetName: name });
    await wait(1500);
    check(`${name}: a second click opens nothing twice`, (await open()).length === wanted.length, { message: again.message, open: (await open()).map(t => t.url || t.pending) });

    const key = (await d.settled(2)).current;
    await d.ask({ action: 'setSetupAction', key, then: 'layout', layout: name });
    await d.monitors.unplug(DESK.left); await d.settled(1); await wait(1300);
    await d.monitors.plug(DESK); await wait(7000);
    check(`${name}: docked again, still one of each`, (await open()).length === wanted.length, (await open()).map(t => t.url || t.pending));
    const before = await open();
    const undone = await d.ask({ action: 'undoLastApply' });
    await wait(1000);
    check(`${name}: Undo closes all of it`, (await open()).length === 0, { message: undone.message, left: await open(), busy: before.filter(t => t.pending) });
  } finally { await d.close(); }
}

main('The pages of the ready-made layouts on the real sites', async () => {
  const groups = [];
  for (let i = 0; i < addresses.length; i += TOGETHER) groups.push([`Group ${i / TOGETHER + 1}`, addresses.slice(i, i + TOGETHER)]);
  console.log(`${addresses.length} addresses in ${groups.length} groups`);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let group = groups.shift(); group; group = groups.shift()) await tryOut(...group);
  }));
});
