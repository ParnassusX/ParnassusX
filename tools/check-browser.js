// What another browser made from Chromium does with Sash: how it calls itself, which of the
// functions Sash uses are there, where its settings are, whether its side panel opens.
//   CHROME_BIN=/path/to/browser HEADED=1 EXTENSION_DIR=dist/extension node tools/check-browser.js
const { check, wait, until, start, main } = require('../tests/harness.js');

const USED = ['windows.create', 'windows.onBoundsChanged', 'tabs.move', 'tabs.discard', 'system.display.getInfo', 'storage.sync.get', 'storage.session.get', 'alarms.create', 'commands.getAll', 'omnibox.setDefaultSuggestion', 'permissions.request', 'action.openPopup', 'sidePanel.open', 'sidePanel.setPanelBehavior'];

main('Sash in this browser', async () => {
  const b = await start({ headed: process.env.HEADED === '1' });
  try {
    const page = await b.openPage('popup.html', 400, 640);
    const about = await page.evaluate(async () => ({ agent: navigator.userAgent, brands: (navigator.userAgentData || { brands: [] }).brands, full: navigator.userAgentData ? (await navigator.userAgentData.getHighEntropyValues(['fullVersionList'])).fullVersionList : null, brave: Boolean(navigator.brave), language: chrome.i18n.getUILanguage() }));
    console.log('  calls itself', JSON.stringify(about));
    const there = await b.worker().evaluate(names => names.filter(name => name.split('.').reduce((o, key) => (o ? o[key] : undefined), chrome) === undefined), USED);
    console.log('  not there in the worker:', JSON.stringify(there));
    const synced = await page.evaluate(() => chrome.storage.sync.set({ probe: 1 }).then(() => chrome.storage.sync.get('probe')).then(({ probe }) => { chrome.storage.sync.remove('probe'); return probe === 1; }).catch(error => error.message));
    console.log('  settings are kept:', synced);
    for (const url of ['chrome://settings/onStartup', 'chrome://extensions/shortcuts', 'chrome://extensions']) {
      const id = await page.evaluate(u => chrome.tabs.create({ url: u }).then(tab => tab.id, error => error.message), url);
      await wait(2500);
      console.log(`  ${url} ->`, typeof id === 'number' ? JSON.stringify(await page.evaluate(i => chrome.tabs.get(i).then(({ url: at, title }) => ({ at, title }), error => error.message), id)) : id);
      if (typeof id === 'number') await page.evaluate(i => chrome.tabs.remove(i).catch(() => {}), id);
    }
    const session = await b.ctx.newCDPSession(page);
    const panels = async () => (await session.send('Target.getTargets')).targetInfos.filter(({ url }) => url.includes('/sidepanel.html')).map(({ type, url }) => `${type} ${url}`);
    await page.locator('#open-manager').click();
    const opened = await until(panels, list => list.length > 0, 6000);
    console.log('  after a click on Manage:', JSON.stringify(opened));
    check('the panel opens', opened.length > 0);
    console.log('  errors', JSON.stringify(b.errors));
  } finally { await b.ctx.close(); }
});
