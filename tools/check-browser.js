// Sash in another browser made from Chromium, Opera and Vivaldi included, which the usual
// tool cannot drive. It talks to the browser through its debugging pipe (to Opera through a
// port), and to Sash through its own functions: windows go where they are told, a layout
// opens and is undone, windows are put back, and after a start those that are missing come
// back. On Windows, with Sash Programs installed, also whether the browser lets them talk.
//   CHROME_BIN=/path/to/browser [BROWSER=opera] node tools/check-browser.js      (needs a screen)
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { check, wait, until, pages, temporaryFolder, allowing, main } = require('../tests/harness.js');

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
  const beside = path.dirname(browser);
  const folder = [beside, ...fs.readdirSync(beside).filter(name => /^\d+(\.\d+)+$/.test(name)).map(name => path.join(beside, name))] // on Windows in the folder of the version
    .flatMap(home => ['locales', 'localization'].map(name => path.join(home, name))).find(name => fs.existsSync(name));
  if (!folder || !fs.existsSync(path.join(folder, 'it.pak'))) return console.log('  no language files beside', browser);
  const [english, italian] = ['en-US.pak', 'it.pak'].map(name => wordsOf(path.join(folder, name)));
  console.log(`  ${english.size} texts in ${folder}`);
  for (const [id, text] of english) if (/^(continue where you left off|on start-?up|.*\b(previous|last) session\b.*|e&?xit|close (microsoft edge|opera|vivaldi)|read your browsing history.*|when .* starts|.*\bstart.*\b(windows|computer|device)\b.*|.*\b(windows|computer|device) starts?\b.*)$/i.test(text.trim()) && text.length < 90) console.log(`  word ${id} | ${text} | ${italian.get(id)}`);
}

// ---- The screen, small enough for a log ----------------------------------------------------

function showScreen() {
  const [command, ...args] = process.platform === 'win32' ? ['powershell.exe', '-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing, System.Windows.Forms
    $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; $m = New-Object IO.MemoryStream
    [Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save($m, [Drawing.Imaging.ImageFormat]::Jpeg); [Convert]::ToBase64String($m.ToArray())`]
    : ['sh', '-c', 'import -window root -resize 1000x -quality 40 jpg:- | base64 -w0'];
  console.log(`SCREEN ${spawnSync(command, args, { maxBuffer: 1e7, encoding: 'utf8' }).stdout.trim()}`);
}

// ---- The browser, through its pipe --------------------------------------------------------

const PORT = process.env.BROWSER === 'opera' ? 9555 : null; // it does not answer on the pipe
const LINUX = process.platform === 'linux' ? ['--no-sandbox', '--password-store=basic'] : [];

async function open(executable, profile, extension, more = []) {
  const way = PORT ? [`--remote-debugging-port=${PORT}`, '--remote-allow-origins=*'] : ['--remote-debugging-pipe', '--enable-unsafe-extension-debugging'];
  const says = path.join(profile, 'says.txt');
  const child = spawn(executable, [`--user-data-dir=${profile}`, ...way, `--load-extension=${extension}`, ...LINUX, '--no-first-run', '--no-default-browser-check', ...more], { stdio: ['ignore', fs.openSync(says, 'a'), fs.openSync(says, 'a'), 'pipe', 'pipe'], env: { ...process.env, ...(more.includes('--lang=it') ? { LANGUAGE: 'it' } : {}) } });
  child.on('exit', (code, signal) => { child.gone = `${code} ${signal || ''}`; });
  for (const stream of child.stdio.slice(3)) stream.on('error', () => {}); // it has gone
  const waiting = new Map();
  let [last, rest] = [0, ''];
  const heard = (part) => { const { id, result, error } = JSON.parse(part); if (waiting.has(id)) { waiting.get(id)(error ? { error: error.message } : result); waiting.delete(id); } };
  child.stdio[4].on('data', (data) => { const parts = (rest + data).split('\0'); rest = parts.pop(); parts.forEach(heard); });
  let socket = null;
  if (PORT) {
    const way = await until(() => fetch(`http://127.0.0.1:${PORT}/json/version`).then(answer => answer.json()).catch(() => null), Boolean, 25000);
    socket = way && new WebSocket(way.webSocketDebuggerUrl);
    const speaks = way && await new Promise((resolve) => { socket.addEventListener('open', () => resolve(true)); socket.addEventListener('error', () => resolve(false)); setTimeout(resolve, 8000, false); });
    if (!speaks) {
      console.log(`  does not answer on the port; it is ${JSON.stringify(way)}; ended: ${child.gone || 'no'}; it says:\n${fs.readFileSync(says, 'utf8').split('\n').slice(-40).join('\n')}`);
      if (process.env.SHOW) showScreen();
      child.kill('SIGKILL');
      throw new Error('the browser does not answer');
    }
    socket.addEventListener('message', ({ data }) => heard(data));
    socket.addEventListener('close', () => console.log(`  the port has closed; ended: ${child.gone || 'no'}`));
  }
  const send = (method, params = {}, sessionId) => new Promise((resolve) => {
    const id = ++last;
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve({ error: 'no answer' }); }, 20000);
    const words = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) });
    if (socket) socket.send(words); else child.stdio[3].write(`${words}\0`);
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

// What the browser itself writes in the settings page that says what opens at the start.
async function startupWords(b) {
  const page = (await b.targets()).find(({ url }) => /:\/\/settings/.test(url)); // to Edge it is not a page
  return page ? b.run(page, `
    const words = [];
    const walk = node => { for (const child of node.childNodes) {
      if (child.nodeType === 3 && child.nodeValue.trim()) words.push(child.nodeValue.trim());
      if (child.nodeType !== 1 || /^(STYLE|SCRIPT|TEMPLATE)$/.test(child.tagName)) continue;
      if (child.shadowRoot) walk(child.shadowRoot);
      walk(child);
    } };
    walk(document.body);
    return [...new Set(words)].filter(text => text.length < 120 && /start|session|left off|tabs|avvi|sessione|interrotto|schede/i.test(text)).slice(0, 25).join(' | ');`).catch(error => error.message) : 'no settings page';
}

const USED = ['windows.create', 'windows.onBoundsChanged', 'tabs.move', 'tabs.discard', 'system.display.getInfo', 'storage.sync.get', 'storage.session.get', 'alarms.create', 'commands.getAll', 'omnibox.setDefaultSuggestion', 'permissions.request', 'action.openPopup', 'sidePanel.open', 'sessions.restore'];

main('Sash in this browser', async () => {
  const executable = fs.realpathSync(process.env.CHROME_BIN);
  showWords(executable);
  const web = await pages();
  const extension = allowing(['sessions', 'nativeMessaging']);
  const profile = temporaryFolder('wlm-other-');
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ brave: { enable_window_closing_confirm: false } }));
  let b = await open(executable, profile, extension);
  try {
    let worker = await sash(b, extension);
    const ev = expression => b.run(worker, expression);
    console.log('  calls itself', await ev('return JSON.stringify((navigator.userAgentData || {}).brands)'), '| Sash calls it', await ev('return browserName()'));
    console.log('  not there:', JSON.stringify(await ev(`return ${JSON.stringify(USED)}.filter(name => name.split('.').reduce((o, key) => (o ? o[key] : undefined), chrome) === undefined)`)));
    await ev('if (!await hasConsent()) await agree();');
    check('settings are kept', await ev("await chrome.storage.sync.set({ probe: 1 }); const { probe } = await chrome.storage.sync.get('probe'); await chrome.storage.sync.remove('probe'); return probe === 1;"));

    // ---- Windows go where they are told ----
    const PLACES = { '/mail': [20, 30, 700, 460], '/docs': [160, 130, 700, 460], '/news': [300, 230, 700, 460] }; // Opera's are at least 676 wide
    const all = () => ev(`return (await chrome.windows.getAll({ populate: true })).map(w => ({ id: w.id, type: w.type, state: w.state, box: [w.left, w.top, w.width, w.height], tabs: w.tabs.map(t => t.url || t.pendingUrl).filter(u => u.startsWith('${web.base}')).map(u => u.slice(${web.base.length})) })).filter(w => w.tabs.length)`);
    const everything = () => ev('return JSON.stringify((await chrome.windows.getAll({ populate: true })).map(w => [w.type, ...w.tabs.map(t => t.url || t.pendingUrl)]))');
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

    // ---- From outside: a shortcut on the desktop, a script, an assistant ----
    const address = await ev("const { links } = await answer({ action: 'getLinks' }); return chrome.runtime.getURL(`open.html#${links[0].code}`);");
    await ev(`const [tab] = await chrome.tabs.query({ url: '${web.base}/mail' }); await chrome.windows.remove(tab.windowId);`);
    spawn(executable, [`--user-data-dir=${profile}`, ...LINUX, '--no-first-run', address], { stdio: 'ignore' }); // a Vivaldi never used would show its welcome instead
    const outside = home(await until(all, home, 15000, 500));
    check('the address of a layout opens it from outside', outside, await all());
    if (!outside) console.log('  instead:', await everything(), JSON.stringify((await b.targets()).filter(({ url }) => url.includes('open.html'))), address);
    if (process.platform === 'win32') { // the command in the panel is: start "" <name> <address>
      const name = await ev("await browserName(); return { Edge: 'msedge' }[I18N.browser()] || I18N.browser().toLowerCase();");
      const known = ['HKCU', 'HKLM'].filter(root => spawnSync('reg', ['query', `${root}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${name}.exe`]).status === 0);
      check(`Windows knows what "start ${name}" is`, known.length > 0, known);
    }

    // ---- The panel, from a click in the popup ----
    await ev("await chrome.windows.create({ url: 'popup.html', type: 'popup', width: 400, height: 640 });"); await wait(1800);
    const popup = (await b.targets()).find(({ url }) => url.endsWith('/popup.html'));
    await b.run(popup, "document.getElementById('open-manager').click();", true);
    const panel = await until(async () => (await b.targets()).filter(({ url }) => url.includes('/sidepanel.html')), list => list.length, 6000);
    const window = await ev("return (await chrome.windows.getAll({ populate: true })).some(w => w.tabs.some(t => (t.url || t.pendingUrl || '').endsWith('/sidepanel.html')))");
    check('the panel opens', panel.length > 0, await b.targets().then(list => list.map(({ type, url }) => `${type} ${url}`)));
    console.log('  the panel is', window ? 'a window of its own' : 'at the side');
    if (process.env.SHOW) { // what a person would see, small enough for a log
      await ev("for (const win of await chrome.windows.getAll({ populate: true })) if (win.tabs.some(t => (t.url || '').endsWith('/popup.html'))) await chrome.windows.remove(win.id);"); await wait(1500);
      showScreen();
    }
    for (const url of ['chrome://settings/onStartup', 'chrome://extensions/shortcuts']) { await ev(`await chrome.tabs.create({ url: '${url}' });`); await wait(2000); console.log(`  ${url} ->`, await ev("const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return `${tab.url} ${tab.title}`")); }
    console.log('  its words:', await startupWords(b));

    // ---- The other programs of the computer ----
    if (process.platform === 'win32' && await ev('return Boolean(WLM_CONFIG.programsUrl)')) {
      const programs = await ev("return { state: await answer({ action: 'getProgramsState' }), seen: (await answer({ action: 'listPrograms' })).windows }");
      check('Sash Programs answers in this browser', programs.state.state === 'ready' && Array.isArray(programs.seen), programs);
      console.log('  it sees', JSON.stringify((programs.seen || []).map(({ name, title }) => `${name}: ${title}`)));
    }

    // Edge on Windows lets an extension from a folder start again only in developer mode.
    await b.send('Target.createTarget', { url: 'chrome://extensions' }); await wait(1500);
    const manager = (await b.targets()).find(({ url }) => /^\w+:\/\/extensions\/?$/.test(url));
    if (manager) await b.run(manager, 'await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });').catch(error => console.log('  no developer mode:', error.message.split('\n')[0]));

    // ---- Closed one at a time, and the browser started again ----
    await ev("for (const win of await chrome.windows.getAll({ populate: true })) if (win.type === 'popup') await chrome.windows.remove(win.id);");
    for (const at of ['/mail', '/docs']) { await ev(`const [tab] = await chrome.tabs.query({ url: '${web.base + at}' }); if (tab) await chrome.windows.remove(tab.windowId);`); await wait(1400); }
    console.log('  left open:', await everything());
    await b.close();
    b = await open(executable, profile, extension); // as it is when new: some reopen the last time by themselves
    worker = await sash(b, extension);
    const missing = await until(() => ev('return (await getScreens()).missing'), Boolean, 15000);
    const back = await all();
    console.log(`  ${back.length ? 'it reopens the last time by itself' : 'it starts empty'}:`, JSON.stringify(back.map(({ tabs }) => tabs)), 'missing', JSON.stringify(missing));
    console.log('  everything open:', await everything());
    const reopened = missing ? await ev('return (await reopenWindows()).message') : null; await wait(2500);
    check('the missing windows come back, in place', home(await all()), { reopened, now: await all() });
    if (process.env.SHOW) { // the same words in Italian
      await b.close();
      b = await open(executable, temporaryFolder('wlm-italian-'), extension, ['--lang=it']);
      await wait(3000); await b.send('Target.createTarget', { url: 'chrome://settings/onStartup' }); await wait(3000);
      console.log('  in Italian:', await startupWords(b));
    }
  } finally { await b.close(); web.close(); }
});
