// Shared by the end-to-end tests: starts real Chrome with the extension loaded,
// serves plain pages to open, and can plug and unplug simulated monitors.
// Needs Playwright. CHROME_BIN picks the browser, SCREENSHOT_DIR saves shots.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

// EXTENSION_DIR=dist/extension runs the same tests on what goes to the store.
// HEADED=1 opens a visible Chrome, for versions too old to simulate monitors.
const EXT_DIR = path.resolve(process.env.EXTENSION_DIR || path.join(__dirname, '..'));
const { BROWSER } = process.env; // another one than Chrome: edge, brave, opera, vivaldi
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const LAPTOP = { left: 0, top: 0, width: 1920, height: 1080 };
const DESK = { left: 1920, top: 0, width: 2560, height: 1440 };

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ' :: ' + JSON.stringify(detail)}`);
}

// Asks until the answer is right or time is up, and returns the last answer.
async function until(ask, right, timeout = 8000, every = 150) {
  const end = Date.now() + timeout;
  let answer;
  do {
    answer = await ask();
    if (right(answer)) return answer;
    await wait(every);
  } while (Date.now() < end);
  return answer;
}

// Folders made for a test, removed when it ends.
const temporary = [];
function temporaryFolder(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temporary.push(dir);
  return dir;
}

// A copy of the extension with a few files changed, for tests that need another
// configuration. edits: { 'lib/config.js': text => newText }. from: REPO has what does
// not ship yet too.
const REPO = path.join(__dirname, '..');
function extensionCopy(edits, from = EXT_DIR) {
  const dir = temporaryFolder('wlm-ext-');
  for (const entry of ['manifest.json', 'background.js', 'background', 'lib', 'locales', '_locales', 'icons', 'library', 'style.css',
    'popup.html', 'popup.js', 'sidepanel.html', 'sidepanel.js', 'sidepanel-screens.js', 'sidepanel-library.js', 'sidepanel-programs.js', 'welcome.html', 'welcome.js', 'open.html', 'open.js']) {
    if (entry === 'sidepanel-programs.js' && !fs.existsSync(path.join(from, entry))) continue;
    fs.cpSync(path.join(from, entry), path.join(dir, entry), { recursive: true });
  }
  for (const [file, edit] of Object.entries(edits)) {
    const full = path.join(dir, file);
    fs.writeFileSync(full, edit(fs.readFileSync(full, 'utf8')));
  }
  return dir;
}

// agreed: the user has already clicked "Agree and start". false leaves the
// extension as it is right after the installation (tests/e2e-consent.js).
async function start({ extension = EXT_DIR, screens = [LAPTOP], headed = process.env.HEADED === '1', profile = null, args = [], locale, env, agreed = true } = {}) {
  const userData = profile || temporaryFolder('wlm-profile-');
  // Brave and Edge ask before they close a window with several tabs: nobody is here to answer.
  const settings = path.join(userData, 'Default', 'Preferences');
  if (BROWSER && !fs.existsSync(settings)) {
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, JSON.stringify({ brave: { enable_window_closing_confirm: false }, browser: { show_prompt_before_closing_tabs: false } }));
  }
  const ctx = await chromium.launchPersistentContext(userData, {
    headless: false, executablePath: process.env.CHROME_BIN || undefined, viewport: null, locale, env,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--no-first-run',
      ...(BROWSER ? ['--enable-unsafe-extension-debugging'] : []),
      // The new headless mode is the whole browser without a visible window, and
      // the only one that can simulate monitors.
      ...(headed ? [] : ['--headless=new', `--screen-info=${screens.map(s => `{${s.left},${s.top} ${s.width}x${s.height}${s.ratio ? ` devicePixelRatio=${s.ratio}` : ''}}`).join('')}`]),
      ...args],
  });
  const started = timeout => (ctx.serviceWorkers()[0] ? Promise.resolve(ctx.serviceWorkers()[0]) : ctx.waitForEvent('serviceworker', { timeout }));
  // Opera does not take it from the command line.
  if (BROWSER && !await started(6000).catch(() => null)) await (await ctx.browser().newBrowserCDPSession()).send('Extensions.loadUnpacked', { path: extension });
  const first = await started(45000).catch(async () => {
    // Says what the browser thinks of the extension, or the reason stays a mystery.
    const page = await ctx.newPage();
    const said = await page.goto('chrome://extensions-internals').then(() => page.locator('body').innerText()).catch(error => error.message);
    const version = await page.evaluate(() => navigator.userAgent).catch(() => '');
    throw new Error(`the extension in ${extension} did not start. ${version} says: ${said.replace(/\s+/g, ' ').slice(0, 1500)}`);
  });
  const id = new URL(first.url()).host;
  if (agreed) await first.evaluate(async () => { if (!await hasConsent()) await agree(); });
  const errors = [];

  // Extension pages live in pop-up windows, so closing browser windows does not
  // close the page that drives the test.
  async function openPage(file, width = 380, height = 600) {
    const url = `chrome-extension://${id}/${file}`;
    const known = new Set(ctx.pages());
    await worker().evaluate(([u, w, h]) => chrome.windows.create({ url: u, type: 'popup', width: w, height: h }), [url, width, height]);
    const page = await until(() => ctx.pages().find(p => !known.has(p) && p.url() === url), Boolean);
    await page.waitForLoadState();
    page.on('pageerror', error => errors.push(`${file}: ${error}`));
    page.on('console', message => { if (message.type() === 'error') errors.push(`${file}: ${message.text()}`); }); // broken rules of the policy too
    await wait(400);
    return page;
  }
  const worker = () => ctx.serviceWorkers().filter(running => running.url().includes(id)).at(-1);
  // An unpacked extension may start again, as after an update, only in developer mode,
  // which is on for whoever loads one by hand. One from the store has no such rule.
  async function developerMode() {
    const settings = await ctx.newPage();
    await settings.goto('chrome://extensions');
    await settings.evaluate(() => new Promise(resolve => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, resolve)));
    await settings.close();
  }
  // As after the installation, with the answer already given.
  const forgetAll = () => worker().evaluate(async () => {
    const { consent } = await chrome.storage.local.get('consent');
    await chrome.storage.local.clear();
    await chrome.storage.local.set({ consent });
  });
  const send = (page, message) => page.evaluate(m => new Promise(resolve => chrome.runtime.sendMessage(m, resolve)), message);

  // Talks to the browser through a page that is open: tests close windows too.
  let cdp = null;
  async function devtools() {
    if (!cdp || cdp.page.isClosed()) {
      const page = ctx.pages().find(p => p.url().endsWith('popup.html')) || ctx.pages()[0];
      cdp = { page, session: await ctx.newCDPSession(page) };
    }
    return cdp.session;
  }
  const monitors = {
    list: async () => (await (await devtools()).send('Emulation.getScreenInfos')).screenInfos,
    unplug: async (left, top = 0) => {
      const target = (await monitors.list()).find(s => s.left === left && s.top === top);
      await (await devtools()).send('Emulation.removeScreen', { screenId: target.id });
    },
    resize: async (left, width, height) => {
      const target = (await monitors.list()).find(s => s.left === left);
      await (await devtools()).send('Emulation.updateScreen', { screenId: target.id, width, height });
    },
    plug: async (screen) => { await (await devtools()).send('Emulation.addScreen', screen); },
  };
  const workersRunning = async () => (await (await devtools()).send('Target.getTargets')).targetInfos.filter(t => t.type === 'service_worker').length;
  async function putWorkerToSleep() {
    const session = await devtools();
    await session.send('ServiceWorker.enable');
    await session.send('ServiceWorker.stopAllWorkers');
    return until(workersRunning, n => n === 0, 5000);
  }

  return { ctx, id, worker, developerMode, openPage, send, forgetAll, monitors, putWorkerToSleep, errors, userData };
}

// ---- A desk with a laptop and a monitor ---------------------------------

async function desk(options = {}) {
  const web = await pages();
  const browser = await start({ screens: [LAPTOP, DESK], ...options });
  const page = await browser.openPage('popup.html');
  // These run in an extension page, so they work while the worker sleeps.
  const windows = async () => new Map((await page.evaluate(() => chrome.windows.getAll({ windowTypes: ['normal', 'popup'] }))).map(w => [w.id, w]));
  const memory = () => page.evaluate(() => chrome.storage.local.get('screenMemory').then(d => d.screenMemory));
  const screens = () => browser.send(page, { action: 'getScreens' });
  return {
    ...browser, web, page, windows, memory, screens,
    ask: message => browser.send(page, message),
    move: (id, to) => page.evaluate(([i, t]) => chrome.windows.update(i, t), [id, to]),
    make: (path, [left, top, width, height], type = 'normal') => page.evaluate(([options]) => chrome.windows.create(options).then(w => w.id), [{ url: web.base + path, left, top, width, height, type }]),
    box: async (id) => { const w = (await windows()).get(id); return w && [w.left, w.top, w.width, w.height]; },
    badge: () => page.evaluate(() => chrome.action.getBadgeText({})),
    // Closes every browser window and returns when they are gone and the extension
    // has noticed. The page that drives the test is a pop-up, so it stays.
    closeAll: async () => {
      const left = () => page.evaluate(() => chrome.windows.getAll({ windowTypes: ['normal'] }).then(ws => ws.map(w => w.id)));
      for (const id of await left()) await page.evaluate(w => chrome.windows.remove(w).catch(() => {}), id);
      await until(left, ids => ids.length === 0, 20000);
      await until(() => page.evaluate(() => chrome.storage.session.get('screenState').then(s => Boolean(s.screenState && s.screenState.closed))), Boolean, 20000);
    },
    // Resolves when the windows have been looked at on a setup with this many screens.
    settled: (count, more = () => true) => until(screens, s => { const now = s.setups.find(x => x.key === s.current); return now && now.screens.length === count && now.places.length > 0 && more(s); }, 12000),
    close: async () => { await browser.ctx.close(); web.close(); },
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// With what Chrome would ask about allowed from the start: its question can only be
// answered with a window in front (e2e-permission.js).
const allowing = (names, from) => extensionCopy({
  'manifest.json': (text) => { const { optional_permissions: extra, ...rest } = JSON.parse(text); return JSON.stringify({ ...rest, permissions: [...rest.permissions, ...extra.filter(name => names.includes(name))] }); },
}, from);
const withClosedList = () => allowing(['sessions']);

// Everything that changes from now on, with the time, for what fails only now and then:
//   const stop = film(look); ...; console.log(await stop());
function film(look, every = 150) {
  const from = Date.now();
  const frames = [];
  let on = true;
  const done = (async () => {
    for (let last; on; await wait(every)) {
      const now = JSON.stringify(await look().catch(error => error.message));
      if (now !== last) frames.push(`+${Date.now() - from} ${now}`);
      last = now;
    }
  })();
  return async () => { on = false; await done; return frames; };
}

// Plain pages; the title is the path, unless a title is given for it.
async function pages(titles = {}) {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><title>${titles[req.url] || req.url}</title>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

function main(name, test) {
  test().then(() => {
    const failed = results.filter(r => !r.ok).length;
    console.log(`\n${name}: ${results.length - failed}/${results.length} checks passed`);
    return failed ? 1 : 0;
  }).catch((error) => {
    console.error(`${name}: the test itself failed:`, error);
    return 2;
  }).then((code) => {
    for (const dir of temporary) {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (error) { console.log(`left behind: ${dir}`); }
    }
    process.exit(code);
  });
}

module.exports = { temporaryFolder, EXT_DIR, REPO, SHOTS: process.env.SCREENSHOT_DIR, LAPTOP, DESK, wait, until, film, check, same, start, desk, pages, extensionCopy, allowing, withClosedList, main };
