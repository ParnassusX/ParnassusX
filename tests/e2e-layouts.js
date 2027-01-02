// Saved layouts through the extension's messages, in real Chrome: saving,
// versions, the library, hostile data, big layouts and a big library.
//   node tests/e2e-layouts.js    (headless: needs no display)
const fs = require('fs');
const path = require('path');
const { EXT_DIR, check, wait, start, pages, main } = require('./harness.js');
const SHAPES = require('../lib/shapes.js');

main('Layouts', async () => {
  const web = await pages();
  const { base } = web;
  const browser = await start();
  const { send } = browser;
  try {
    const sw = browser.worker();
    const panel = await browser.openPage('sidepanel.html', 400, 760);
    const fresh = browser.forgetAll;
    const normalWindows = () => sw.evaluate(() => chrome.windows.getAll({ populate: true, windowTypes: ['normal'] })
      .then(ws => ws.map(w => ({ tabs: w.tabs.map(t => ({ url: t.url || t.pendingUrl, pinned: t.pinned })) }))));
    const allUrls = async () => (await normalWindows()).flatMap(w => w.tabs.map(t => t.url));

    await fresh();
    await sw.evaluate(async b => {
      const w = await chrome.windows.create({ url: b + '/a' });
      await chrome.tabs.update(w.tabs[0].id, { pinned: true });
      await chrome.tabs.create({ windowId: w.id, url: b + '/b', active: true });
      await chrome.windows.create({ url: b + '/c' });
    }, base);
    await wait(600);

    // ---- Save, capture, duplicate protection ----
    const saved = await send(panel, { action: 'saveCurrentLayout', presetName: 'Work' });
    check('save current layout succeeds', saved.status === 'success' && saved.success === true, saved);
    const dup = await send(panel, { action: 'saveCurrentLayout', presetName: 'Work' });
    check('saving an existing name is refused with an error status', dup.status === 'error' && dup.success === false, dup);

    // ---- By default nothing is ever closed ----
    const extra = await sw.evaluate(b => chrome.windows.create({ url: b + '/unrelated' }).then(w => w.id), base);
    await sw.evaluate(async (b) => {
      const [tab] = (await chrome.tabs.query({})).filter(t => t.url === b + '/c');
      await chrome.windows.update(tab.windowId, { left: 700, top: 300, width: 600, height: 500 });
    }, base);
    const windowsBefore = (await normalWindows()).length;
    const safeApply = await send(panel, { action: 'applyPreset', presetName: 'Work' });
    check('by default apply moves windows and closes nothing', /1 window moved\.$/.test(safeApply.message) && (await normalWindows()).length === windowsBefore, safeApply);
    check('and what it did can be undone', (await send(panel, { action: 'getLastSession' })).session.name === 'Work');
    await sw.evaluate(id => chrome.windows.remove(id), extra);
    await sw.evaluate(() => chrome.storage.sync.set({ presetBehavior: 'close_all' }));

    // ---- Apply restores URLs and the pinned flag ----
    await sw.evaluate(async b => {
      const spare = await chrome.windows.create({ url: b + '/spare' });
      for (const w of await chrome.windows.getAll({ windowTypes: ['normal'] })) if (w.id !== spare.id) await chrome.tabs.remove((await chrome.tabs.query({ windowId: w.id })).map(t => t.id)); // Edge asks before it closes a window with a pinned tab
    }, base);
    const applied = await send(panel, { action: 'applyPreset', presetName: 'Work' });
    check('apply succeeds', applied.status === 'success', applied);
    await wait(700);
    const urls = await allUrls();
    check('restored windows contain every saved URL', ['/a', '/b', '/c'].every(p => urls.some(u => u && u.endsWith(p))), urls);
    const first = (await normalWindows()).flatMap(w => w.tabs).find(t => t.url && t.url.endsWith('/a'));
    check('pinned flag survives on the restored first tab', !!(first && first.pinned), first);
    check('the window outside the layout was closed, as the setting says', !urls.some(u => u && u.endsWith('/spare')), urls);

    // ---- Undo last apply ----
    const undoInfo = await send(panel, { action: 'getLastSession' });
    check('apply that closed windows is remembered for undo', !!undoInfo.session, undoInfo);
    const undone = await send(panel, { action: 'undoLastApply' });
    check('undo last apply succeeds', undone.status === 'success', undone);
    await wait(500);
    const afterUndo = await allUrls();
    check('undo brings the closed window back and closes what was opened', afterUndo.some(u => u && u.endsWith('/spare')) && !afterUndo.some(u => u && u.endsWith('/a')), { afterUndo, said: undone.message, applied: applied.message });
    check('undo clears the remembered session', (await send(panel, { action: 'getLastSession' })).session === null);

    // ---- Versions: update then restore previous ----
    await sw.evaluate(async b => { await chrome.tabs.create({ url: b + '/d' }); }, base);
    await wait(300);
    const upd = await send(panel, { action: 'updateCurrentLayout', presetName: 'Work' });
    check('update keeps the previous version', upd.success === true, upd);
    const reverted = await send(panel, { action: 'revertPreset', presetName: 'Work' });
    check('restore previous version succeeds', reverted.success === true, reverted);
    const stored = (await send(panel, { action: 'getPresets' })).presets.Work;
    check('restored version does not include the newer tab', !JSON.stringify(stored.windows).includes('/d'), stored.windows.map(w => w.tabs.length));

    // ---- Rename and duplicate ----
    const renamed = await send(panel, { action: 'renamePreset', presetName: 'Work', newName: 'Deep work' });
    check('rename succeeds', renamed.success === true, renamed);
    const copied = await send(panel, { action: 'duplicatePreset', presetName: 'Deep work' });
    check('duplicate creates a copy', copied.success === true, copied);
    const names = Object.keys((await send(panel, { action: 'getPresets' })).presets);
    check('names after rename and duplicate', names.includes('Deep work') && names.includes('Deep work (copy)'), names);

    // ---- Library: install and apply a built-in layout ----
    const [template] = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'library', 'templates.json'), 'utf8')).templates;
    const readyMade = { action: 'installPreset', presetName: template.en.name, layoutData: SHAPES.asDrawn(template) };
    const installed = await send(panel, readyMade);
    check('library preset installs', installed.success === true, installed);
    const again = await send(panel, readyMade);
    check('installing the same library preset twice gets a unique name', again.success === true, again);

    // ---- Import rejects file: URLs, apply of stored file: presets is refused ----
    await sw.evaluate(() => chrome.storage.local.set({ presets: { Evil: { windows: [{ tabs: [{ url: 'file:///etc/hostname' }] }], displays: [] } } }));
    const evil = await send(panel, { action: 'applyPreset', presetName: 'Evil' });
    check('applying a stored file: preset is refused', evil.status === 'error', evil);
    await wait(400);
    const tabUrls = await sw.evaluate(() => chrome.tabs.query({}).then(ts => ts.map(t => t.url)));
    check('no file: tab is opened', !tabUrls.some(u => u && u.startsWith('file:')), tabUrls);

    // ---- Big layouts: only the front tab of each window loads ----
    const manyTabs = { windows: [{ left: 10, top: 10, width: 900, height: 700, displayId: '1',
      tabs: Array.from({ length: 14 }, (_, i) => ({ url: `${base}/lazy${i}`, title: `lazy ${i}`, active: i === 0 })) }],
      displays: [{ id: '1', isPrimary: true, bounds: { left: 0, top: 0, width: 1920, height: 1080 } }] };
    await fresh();
    await send(panel, { action: 'savePreset', presetName: 'Many tabs', layoutData: manyTabs });
    const lazyState = () => sw.evaluate((b) => chrome.tabs.query({}).then(ts => ts.filter(t => t.url && t.url.startsWith(b + '/lazy'))
      .map(t => ({ discarded: t.discarded }))), base);
    await sw.evaluate(() => chrome.storage.sync.set({ lazyTabs: true }));
    await send(panel, { action: 'applyPreset', presetName: 'Many tabs' });
    await wait(1200);
    const lazy = await lazyState();
    check('a 14-tab layout loads only the front tab', lazy.length === 14 && lazy.filter(t => t.discarded).length === 13, { total: lazy.length, discarded: lazy.filter(t => t.discarded).length });
    await sw.evaluate(() => chrome.storage.sync.set({ lazyTabs: false }));
    await send(panel, { action: 'undoLastApply' });
    await send(panel, { action: 'applyPreset', presetName: 'Many tabs' });
    await wait(1200);
    const eager = await lazyState();
    check('with the setting off, every tab loads', eager.length === 14 && eager.filter(t => t.discarded).length === 0, { total: eager.length, discarded: eager.filter(t => t.discarded).length });
    await sw.evaluate(() => chrome.storage.sync.set({ lazyTabs: true }));
    check('the toolbar icon opens the popup, not the side panel',
      (await sw.evaluate(() => chrome.sidePanel.getPanelBehavior())).openPanelOnActionClick === false);

    // ---- A large library must never lock the extension (undo log is size-capped) ----
    const bigLayout = (i) => ({ windows: Array.from({ length: 4 }, (_, w) => ({ left: 10, top: 10, width: 900, height: 700, displayId: '1',
      tabs: Array.from({ length: 12 }, (_, t) => ({ url: `https://example.com/p${i}/${w}/${t}?q=${'x'.repeat(60)}`, title: `Document ${i} ${w} ${t} with a realistic long title`, active: t === 0 })) })),
      displays: [{ id: '1', isPrimary: true, bounds: { left: 0, top: 0, width: 1920, height: 1080 } }] });
    const bigData = {};
    for (let i = 0; i < 200; i++) bigData[`Big ${String(i).padStart(3, '0')}`] = bigLayout(i);
    await fresh();
    await send(panel, { action: 'importPresets', data: bigData });
    const presetsBytes = await sw.evaluate(() => new Promise(r => chrome.storage.local.getBytesInUse('presets', r)));
    let failures = 0;
    for (let k = 0; k < 12; k++) {
      const r = await send(panel, { action: 'renamePreset', presetName: `Big ${String(k).padStart(3, '0')}`, newName: `Renamed ${k}` });
      if (r.status !== 'success') failures++;
    }
    const totalBytes = await sw.evaluate(() => new Promise(r => chrome.storage.local.getBytesInUse(null, r)));
    check(`12 edits succeed on a ${(presetsBytes / 1048576).toFixed(1)} MB library`, failures === 0, { failures });
    check('storage stays under the 10 MB quota with margin', totalBytes < 9.5 * 1048576, (totalBytes / 1048576).toFixed(2));
    const del = await send(panel, { action: 'deletePreset', presetName: 'Renamed 11' });
    check('delete still works on a large library', del.success === true, del);
    await fresh();

    // ---- Screens info and settings ----
    const screens = await send(panel, { action: 'getDisplays' });
    check('display info is reported with a signature', screens.status === 'success' && typeof screens.signature === 'string', screens);

    check('extension pages raised no uncaught errors', browser.errors.length === 0, browser.errors);
  } finally {
    await browser.ctx.close();
    web.close();
  }
});
