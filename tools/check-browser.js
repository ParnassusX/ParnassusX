// Sash in another browser made from Chromium, Opera and Vivaldi included, which the usual
// tool cannot drive. It talks to the browser through its debugging pipe, and to Sash through
// its own functions: windows go where they are told, a layout opens and is undone, windows
// are put back, and after a start those that are missing come back.
//   CHROME_BIN=/path/to/browser [BROWSER=opera] node tools/check-browser.js      (needs a screen)
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { check, wait, until, pages, temporaryFolder, withClosedList, main } = require('../tests/harness.js');

// ---- The words of its own settings, from its language files -------------------------------

function wordsOf(file) {
  const bytes = fs.readFileSync(file);
  const five = bytes.readUInt32LE(0) === 5;
  const [count, encoding, from] = five ? [bytes.readUInt16LE(8), bytes[4], 12] : [bytes.readUInt32LE(4), bytes[8], 9];
  const entry = i => [bytes.readUInt16LE(from + 6 * i), bytes.readUInt32LE(from + 6 * i + 2)];
  const words = new Map();
  for (let i = 0; i < count && from + 6 * i + 12 <= bytes.length; i++) {
    const [[id, at], [, end]] = [entry(i), entry(i + 1)];
    if (end > at && end - at < 2000 && end <= bytes.length) words.set(id, bytes.subarray(at, end).toString(encoding === 2 ? 'utf16le' : 'utf8'));
  }
  return words;
}
function showWords(browser) {
  const folder = ['locales', 'localization'].map(name => path.join(path.dirname(browser), name)).find(name => fs.existsSync(name));
  if (!folder) return console.log('  no language files beside', browser);
  const [english, italian] = ['en-US.pak', 'it.pak'].map(name => wordsOf(path.join(folder, name)));
  console.log(`  ${english.size} texts in ${folder}`);
  for (const [id, text] of english) if (/^(continue where you left off|on start-?up|.*\b(previous|last) session\b.*|e&?xit|close (microsoft edge|opera|vivaldi)|read your browsing history.*|when .* starts)$/i.test(text.trim()) && text.length < 90) console.log(`  word ${id} | ${text} | ${italian.get(id)}`);
}

// ---- The browser, through its pipe --------------------------------------------------------

async function open(executable, profile, extension, more = []) {
  const child = spawn(executable, [`--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--load-extension=${extension}`, '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--password-store=basic', ...more], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const waiting = new Map();
  let [last, rest] = [0, ''];
  child.stdio[4].on('data', (data) => {
    const parts = (rest + data).split('\0');
    rest = parts.pop();
    for (const part of parts) { const { id, result, error } = JSON.parse(part); if (waiting.has(id)) { waiting.get(id)(error ? { error: error.message } : result); waiting.delete(id); } }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve) => {
    const id = ++last;
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve({ error: 'no answer' }); }, 20000);
    child.stdio[3].write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });
  const targets = async () => (await send('Target.getTargets')).targetInfos || [];
  const sessions = new Map();
  // Runs in a page or in the worker. click: as if the user had clicked.
  async function run(target, expression, click = false) {
    if (!sessions.has(target.targetId)) sessions.set(target.targetId, (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId);
    const { result = {}, exceptionDetails, error } = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true, userGesture: click }, sessions.get(target.targetId));
    if (error || exceptionDetails) throw new Error(error || (exceptionDetails.exception || {}).description || exceptionDetails.text);
    return result.value;
  }
  const close = async () => { send('Browser.close'); await Promise.race([new Promise(resolve => child.once('exit', resolve)), wait(8000).then(() => child.kill('SIGKILL'))]); };
  return { send, targets, run, close };
}

// The worker of Sash. Some browsers do not take an extension from the command line.
async function sash(b, extension) {
  // The browser may have workers of its own, and ours may still be starting.
  const find = async () => {
    for (const target of await b.targets()) {
      if (target.type === 'service_worker' && target.url.startsWith('chrome-extension://') && await b.run(target, 'return typeof I18N === "object" && typeof getScreens === "function"').catch(() => false)) return target;
    }
    return null;
  };
  let worker = await until(find, Boolean, process.env.BROWSER === 'edge' ? 30000 : 10000);
  if (!worker) {
    console.log('  not taken from the command line; asked through the pipe:', JSON.stringify(await b.send('Extensions.loadUnpacked', { path: extension })));
    worker = await until(find, Boolean, 10000);
  }
  if (!worker) {
    await b.send('Target.createTarget', { url: 'chrome://extensions-internals' }); await wait(2500);
    const page = (await b.targets()).find(({ url }) => url.includes('extensions-internals'));
    console.log('  targets', JSON.stringify((await b.targets()).map(({ type, url }) => `${type} ${url.slice(0, 90)}`)));
    if (page) console.log('  extensions', await b.run(page, "return JSON.stringify(JSON.parse(document.body.innerText).filter(one => one.location !== 'COMPONENT').map(({ name, id, location, disable_reasons, path }) => ({ name, id, location, disable_reasons, path })))").catch(error => error.message));
    throw new Error('the extension did not start');
  }
  return worker;
}

const USED = ['windows.create', 'windows.onBoundsChanged', 'tabs.move', 'tabs.discard', 'system.display.getInfo', 'storage.sync.get', 'storage.session.get', 'alarms.create', 'commands.getAll', 'omnibox.setDefaultSuggestion', 'permissions.request', 'action.openPopup', 'sidePanel.open', 'sessions.restore'];

main('Sash in this browser', async () => {
  const executable = fs.realpathSync(process.env.CHROME_BIN);
  showWords(executable);
  const web = await pages();
  const extension = withClosedList();
  const profile = temporaryFolder('wlm-other-');
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ brave: { enable_window_closing_confirm: false } }));
  let b = await open(executable, profile, extension);
  try {
    let worker = await sash(b, extension);
    const ev = expression => b.run(worker, expression);
    console.log('  calls itself', await ev('return JSON.stringify((navigator.userAgentData || {}).brands)'), '| Sash calls it', await ev('return I18N.browser()'), '| Vivaldi adds to its tabs:', await ev("const [tab] = await chrome.tabs.query({}); return tab ? Object.keys(tab).filter(key => /viv/i.test(key)).join() : 'no tab'"));
    console.log('  not there:', JSON.stringify(await ev(`return ${JSON.stringify(USED)}.filter(name => name.split('.').reduce((o, key) => (o ? o[key] : undefined), chrome) === undefined)`)));
    await ev('if (!await hasConsent()) await agree();');
    check('settings are kept', await ev("await chrome.storage.sync.set({ probe: 1 }); const { probe } = await chrome.storage.sync.get('probe'); await chrome.storage.sync.remove('probe'); return probe === 1;"));

    // ---- Windows go where they are told ----
    const PLACES = { '/mail': [40, 40, 640, 460], '/docs': [300, 160, 640, 460], '/news': [560, 280, 640, 460] };
    const all = () => ev(`return (await chrome.windows.getAll({ populate: true })).map(w => ({ id: w.id, type: w.type, state: w.state, box: [w.left, w.top, w.width, w.height], tabs: w.tabs.map(t => t.url || t.pendingUrl).filter(u => u.startsWith('${web.base}')).map(u => u.slice(${web.base.length})) })).filter(w => w.tabs.length)`);
    const near = (a, b) => a.every((side, i) => Math.abs(side - b[i]) <= 12);
    for (const [at, [left, top, width, height]] of Object.entries(PLACES)) await ev(`await chrome.windows.create({ url: '${web.base + at}', left: ${left}, top: ${top}, width: ${width}, height: ${height} });`);
    await wait(2500);
    const first = await all();
    check('new windows open where they are told', first.length === 3 && first.every(({ box, tabs }) => near(box, PLACES[tabs[0]])), first);
    for (const { box, tabs } of first) PLACES[tabs[0]] = box;
    const home = list => list.length === 3 && list.every(({ box, tabs }) => near(box, PLACES[tabs[0]]));
    console.log('  monitors', await ev("return JSON.stringify((await chrome.system.display.getInfo()).map(({ id, name, bounds, isPrimary }) => ({ id, name, bounds, isPrimary })))"));

    // ---- Put back, as when the screens return ----
    await ev('await capture();');
    await ev("for (const win of await chrome.windows.getAll()) if (win.type === 'normal') await chrome.windows.update(win.id, { left: 100, top: 100, width: 700, height: 500 }); clearTimeout(captureTimer); const s = await readScreens(); s.state.changed = true; await writeScreens(s); await settle();");
    await wait(1500);
    check('windows are put back', home(await all()), await all());

    // ---- A layout ----
    console.log('  saved:', await ev("return (await answer({ action: 'saveCurrentLayout', presetName: 'Day' })).message"));
    const ids = (await all()).map(({ id }) => id);
    await ev(`for (const id of ${JSON.stringify(ids.slice(0, 2))}) await chrome.windows.remove(id);`); await wait(1200);
    const applied = await ev("return (await applyPreset('Day', {})).message").catch(error => error.message);
    await wait(2500);
    check('a layout opens what is missing, where it was', home(await all()), { applied, now: await all() });
    await ev('await undoLastApply();'); await wait(800);
    check('and Undo closes it again', (await all()).length === 1, await all());
    await ev("await applyPreset('Day', {});"); await wait(2500);

    // ---- The panel, from a click in the popup ----
    await ev("await chrome.windows.create({ url: 'popup.html', type: 'popup', width: 400, height: 640 });"); await wait(1800);
    const popup = (await b.targets()).find(({ url }) => url.endsWith('/popup.html'));
    await b.run(popup, "document.getElementById('open-manager').click();", true);
    const panel = await until(async () => (await b.targets()).filter(({ url }) => url.includes('/sidepanel.html')), list => list.length, 6000);
    const window = await ev("return (await chrome.windows.getAll({ populate: true })).some(w => w.tabs.some(t => (t.url || t.pendingUrl || '').endsWith('/sidepanel.html')))");
    check('the panel opens', panel.length > 0, await b.targets().then(list => list.map(({ type, url }) => `${type} ${url}`)));
    console.log('  the panel is', window ? 'a window of its own' : 'at the side');
    if (process.env.SHOW) { // what a person would see, small enough for a log
      await wait(1500);
      const { stdout } = spawnSync('import', ['-window', 'root', '-resize', '1000x', '-quality', '40', 'jpg:-'], { maxBuffer: 1e7 });
      if (stdout && stdout.length) console.log(`SCREEN ${stdout.toString('base64')}`);
    }
    for (const url of ['chrome://settings/onStartup', 'chrome://extensions/shortcuts']) { await ev(`await chrome.tabs.create({ url: '${url}' });`); await wait(2000); console.log(`  ${url} ->`, await ev("const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return `${tab.url} ${tab.title}`")); }

    // ---- Closed one at a time, and the browser started again ----
    await ev("for (const win of await chrome.windows.getAll({ populate: true })) if (win.type === 'popup') await chrome.windows.remove(win.id);");
    for (const at of ['/mail', '/docs']) { await ev(`const [tab] = await chrome.tabs.query({ url: '${web.base + at}' }); await chrome.windows.remove(tab.windowId);`); await wait(1400); }
    await b.close();
    b = await open(executable, profile, extension, ['--restore-last-session']);
    worker = await sash(b, extension);
    const missing = await until(() => ev('return (await getScreens()).missing'), Boolean, 15000);
    const back = await all();
    console.log('  after the start', JSON.stringify(back.map(({ tabs }) => tabs)), 'missing', JSON.stringify(missing));
    console.log('  everything open:', await ev('return JSON.stringify((await chrome.windows.getAll({ populate: true })).map(w => [w.type, ...w.tabs.map(t => t.url || t.pendingUrl)]))'));
    const reopened = missing ? await ev('return (await reopenWindows()).message') : null; await wait(2500);
    check('the missing windows come back, in place', home(await all()), { reopened, now: await all() });
  } finally { await b.close(); web.close(); }
});
