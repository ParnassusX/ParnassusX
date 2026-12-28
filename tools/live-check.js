// Does the extension do anything that Windows does not already do? Asked on this
// computer, with its real screens.
//   node tools/live-check.js              a lower resolution, back and forth
//   node tools/live-check.js unplug       the external monitor off and on
//   node tools/live-check.js simulated    simulated monitors that behave like
//                                         Windows 11, to try this script
//   node tools/live-check.js reopen       touches no screen: every window closed,
//                                         Chrome still running, then opened again
//   node tools/live-check.js eight        touches no screen: Chrome starts, and eight
//                                         small windows open by themselves in place
//                                         (these two also on macOS and Linux)
// Add "brief" to tell only the last story without the extension.
// It opens a separate Chrome with an empty profile: the browser in daily use is not
// touched. The same story is told twice, first with the memory switched off, to see
// what Windows does by itself, then with the extension at work:
//   1. three windows on the external screen, then it goes away
//   2. on the laptop one window is left alone, two are rearranged
//   3. the screen returns
//   4. it goes away again: is the laptop as it was left?
//   5. Chrome is closed and opened again, then the screen returns
//   6. Chrome is closed on the laptop and opened the next morning at the desk
// Needs Playwright, and Python for the real screens. CHROME_BIN picks the browser
// (Chrome itself no longer accepts --load-extension: use Chrome for Testing).
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const { LAPTOP, DESK, check, wait, until, start, pages, temporaryFolder, main } = require('../tests/harness.js');

const HOW = ['unplug', 'simulated', 'reopen', 'eight'].includes(process.argv[2]) ? process.argv[2] : 'resolution';
const CLOSE_PX = 3; // scaled screens round
const BRIEF = process.argv.includes('brief');
const WATCH_MS = 7000;
const START_MS = 9500; // Chrome has to open its windows first

// The real screens, through tools/live-check.py.
function realScreens() {
  const child = spawn('python', [path.join(__dirname, 'live-check.py'), HOW], { stdio: ['pipe', 'pipe', 'inherit'] });
  let text = '';
  let read = 0;
  child.stdout.on('data', (data) => { text += data; });
  const answer = async (word) => {
    const line = await until(() => text.slice(read).split(/\r?\n/).find(l => l.startsWith(word) || l.startsWith('NOTHING')), Boolean, 40000, 20);
    if (!line || line.startsWith('NOTHING')) throw new Error(line || `the helper never said ${word}`);
    read = text.lastIndexOf(line) + line.length;
    return line;
  };
  const say = (command, word) => { child.stdin.write(`${command}\n`); return answer(word); };
  return { ready: () => answer('READY'), away: () => say('away', 'AWAY'), home: () => say('home', 'HOME'), end: () => say('end', 'END') };
}

// Closing every window does not always close Chrome. Opened again, by a second
// start of the same program as a click on its icon does, Chrome brings back the
// window where it was closed. To make that the wrong place without touching the
// screens, the window is moved while the memory is off.
async function reopen() {
  const web = await pages();
  const profile = temporaryFolder('wlm-profile-');
  const browser = await start({ headed: true, profile });
  try {
    const page = await browser.openPage('popup.html', 360, 420);
    const settings = await browser.ctx.newPage();
    await settings.goto('chrome://settings/onStartup');
    await settings.evaluate(() => chrome.settingsPrivate.setPref('session.restore_on_startup', 1)); // continue where you left off
    const { left, top } = await page.evaluate(() => chrome.system.display.getInfo().then(all => all.find(d => d.isPrimary).workArea));
    const [wanted, moved] = [[left + 60, top + 60, 900, 640], [left + 260, top + 160, 700, 500]]; // both fit on 1024x768
    const url = `${web.base}/reopened`;
    const at = () => page.evaluate(u => chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }).then(ws => ws.filter(w => w.tabs.some(t => (t.url || t.pendingUrl) === u)).map(w => [w.left, w.top, w.width, w.height])[0]), url);
    const close = (a, b) => Boolean(a) && a.every((v, i) => Math.abs(v - b[i]) <= CLOSE_PX);
    const bounds = ([l, t, width, height]) => ({ left: l, top: t, width, height });

    const id = await page.evaluate(options => chrome.windows.create(options).then(w => w.id), { url, ...bounds(wanted) });
    await wait(2500);
    await browser.send(page, { action: 'setScreenMode', mode: 'off' });
    await page.evaluate(([w, to]) => chrome.windows.update(w, to), [id, bounds(moved)]);
    await wait(500);
    // That window goes last: Chrome reopens what was closed last.
    const others = () => page.evaluate(last => chrome.windows.getAll({ windowTypes: ['normal'] }).then(ws => ws.map(w => w.id).filter(w => w !== last)), id);
    for (const other of await others()) await page.evaluate(w => chrome.windows.remove(w), other);
    await until(others, list => list.length === 0);
    await page.evaluate(w => chrome.windows.remove(w), id);
    await browser.send(page, { action: 'setScreenMode', mode: 'auto' });
    await wait(2500);
    check('every window is closed and Chrome is still running', await at() === undefined);

    spawn(process.env.CHROME_BIN || chromium.executablePath(), [`--user-data-dir=${profile}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { stdio: 'ignore' });
    const reopened = await until(at, Boolean, 15000, 50);
    check('Chrome reopens the window where it was closed, not where it belongs', close(reopened, moved), { reopened, moved });
    const back = await until(at, now => close(now, wanted), 9000);
    check('and Sash puts it back', close(back, wanted), { back, wanted });
    check('no page reported an error', browser.errors.length === 0, browser.errors);
  } finally { await browser.ctx.close(); web.close(); }
}

// What someone who follows prices wants in the morning: Chrome starts and eight
// windows are there, side by side on the main screen, without a click.
async function eight() {
  const web = await pages();
  const profile = temporaryFolder('wlm-profile-');
  let browser = await start({ headed: true, profile });
  try {
    let page = await browser.openPage('popup.html', 360, 420);
    const displays = await page.evaluate(() => chrome.system.display.getInfo().then(all => all.map(({ id, isPrimary, bounds, workArea }) => ({ id, isPrimary, bounds, workArea }))));
    const { id: displayId, workArea: area } = displays.find(d => d.isPrimary);
    const [width, height] = [Math.floor(area.width / 4), Math.floor(area.height / 2)];
    const place = i => [area.left + (i % 4) * width, area.top + Math.floor(i / 4) * height, width, height];
    const close = (a, b) => Boolean(a) && a.every((v, i) => Math.abs(v - b[i]) <= 8); // frames differ between systems

    const ordinary = await page.evaluate(options => chrome.windows.create(options).then(async (w) => { await new Promise(r => setTimeout(r, 500)); const { width: got } = await chrome.windows.get(w.id); await chrome.windows.remove(w.id); return got; }), { url: `${web.base}/ordinary`, left: area.left, top: area.top, width, height });
    console.log(`main screen ${area.width}x${area.height}: each window has to be ${width}x${height}. An ordinary one comes out ${ordinary} wide.`);
    const windows = Array.from({ length: 8 }, (_, i) => { const [left, top] = place(i); return { left, top, width, height, displayId, compact: true, tabs: [{ url: `${web.base}/chart-${i + 1}`, title: `Chart ${i + 1}`, active: true }] }; });
    await browser.send(page, { action: 'savePreset', presetName: 'Eight', layoutData: { displays, windows } });
    const { current } = await browser.send(page, { action: 'getScreens' });
    await browser.send(page, { action: 'setSetupAction', key: current, then: 'layout', layout: 'Eight' });
    await browser.ctx.close();

    const from = Date.now();
    browser = await start({ headed: true, profile });
    page = await browser.openPage('popup.html', 360, 420);
    const open = () => page.evaluate(base => chrome.windows.getAll({ populate: true, windowTypes: ['popup'] }).then(ws => Object.fromEntries(ws.map(w => [(w.tabs[0].url || w.tabs[0].pendingUrl).replace(base, ''), [w.left, w.top, w.width, w.height]]))), web.base);
    const ready = now => windows.every((_, i) => close(now[`/chart-${i + 1}`], place(i)));
    const morning = await until(open, ready, 25000, 200);
    check(`Chrome starts and all eight windows open in their place, with no click (after ${((Date.now() - from) / 1000).toFixed(1)} s)`, ready(morning), morning);
    await wait(1500);
    check('no page reported an error', browser.errors.length === 0, browser.errors);
  } finally { await browser.ctx.close(); web.close(); }
}

const measure = async () => {
  const simulated = HOW === 'simulated';
  if (!simulated && process.platform !== 'win32') throw new Error('The real check works on Windows only. Try: node tools/live-check.js simulated');
  const web = await pages();
  const screens = simulated ? null : realScreens();
  if (screens) await screens.ready();
  const results = [];
  let browser = null;
  let page = null;

  const ask = message => browser.send(page, message);
  const open = async (profile, layout, args = []) => {
    browser = await start({ headed: !simulated, screens: layout, profile, args });
    page = await browser.openPage('popup.html', 360, 420);
  };
  // Windows are found by their page: after a restart they have new ids.
  const windows = async () => {
    const all = await page.evaluate(() => chrome.windows.getAll({ populate: true }));
    return Object.fromEntries(all.flatMap(w => w.tabs.map(tab => tab.url || tab.pendingUrl || '').filter(url => url.startsWith(web.base))
      .map(url => [url.slice(web.base.length + 1), { id: w.id, at: [w.left, w.top, w.width, w.height, w.state] }])));
  };
  const close = (a, b) => a && b && a[4] === b[4] && [0, 1, 2, 3].every(i => Math.abs(a[i] - b[i]) <= CLOSE_PX);
  // What a person does with the mouse. A minimized window can open maximized, so
  // it may take a second try.
  const place = async (name, { state = 'normal', ...at }) => {
    for (let i = 0; i < 3; i++) {
      const { id } = (await windows())[name];
      await page.evaluate(([w, bounds, s]) => chrome.windows.update(w, { state: 'normal' }).then(() => chrome.windows.update(w, bounds)).then(() => (s === 'normal' ? null : chrome.windows.update(w, { state: s }))), [id, at, state]);
      await wait(250);
      const now = (await windows())[name].at;
      if (state === 'normal' ? close(now, [at.left, at.top, at.width, at.height, 'normal']) : now[4] === state) return;
    }
  };
  // Watches until time is up; says which windows are where they should be, and since when.
  const watch = async (wanted, time = WATCH_MS) => {
    const from = Date.now();
    const since = {};
    let now = {};
    while (Date.now() - from < time) {
      now = await windows();
      for (const name of Object.keys(wanted)) {
        if (!close(now[name] && now[name].at, wanted[name])) delete since[name];
        else if (since[name] === undefined) since[name] = (Date.now() - from) / 1000;
      }
      await wait(100);
    }
    return Object.fromEntries(Object.keys(wanted).map(name => [name, { back: since[name] !== undefined, since: since[name], now: now[name] && now[name].at, wanted: wanted[name] }]));
  };
  const positions = async names => { const all = await windows(); return Object.fromEntries(names.map(name => [name, all[name].at])); };

  const names = ['alone', 'moved', 'maximized'];
  const STORIES = {
    returns: 'the screen returns',
    again: 'away again, the laptop as it was left',
    restarted: 'Chrome restarted, then the screen returns',
    morning: 'Chrome closed on the laptop, opened at the desk',
  };

  async function story(mode, brief) {
    const profile = temporaryFolder('wlm-profile-');
    await open(profile, [LAPTOP, DESK]);
    const displays = await page.evaluate(() => chrome.system.display.getInfo());
    const laptop = displays.find(d => d.isPrimary).workArea;
    const outside = (displays.find(d => !d.isPrimary) || displays[0]).workArea;
    if (mode === 'off') for (const d of displays) console.log(`${d.isPrimary ? 'main' : 'external'} screen ${JSON.stringify(d.bounds)}`);
    // Windows 11, as measured on a real computer: what is on a screen that goes
    // away is minimized, and opened in its place again when the screen returns,
    // as long as it is still the same window.
    let kept = [];
    const away = simulated
      ? async () => {
        kept = Object.values(await windows()).filter(w => w.at[0] >= DESK.left || w.at[4] === 'maximized');
        await browser.monitors.unplug(DESK.left);
        for (const { id } of kept) await page.evaluate(i => chrome.windows.update(i, { state: 'minimized' }), id);
      }
      : screens.away;
    const home = simulated
      ? async () => {
        if (!browser) return 'HOME same';
        await browser.monitors.plug(DESK);
        const now = await windows();
        for (const { id, at: [left, top, width, height, state] } of kept) {
          const entry = Object.entries(now).find(([, w]) => w.id === id);
          if (entry) await place(entry[0], { left, top, width, height, state });
        }
        return 'HOME same';
      }
      : screens.home;
    const restart = async (layout) => {
      await open(profile, layout, ['--restore-last-session']);
      await until(windows, all => names.every(name => name in all), 8000);
    };
    const quit = async () => { await browser.ctx.close(); browser = null; };
    // The last story: closed on the laptop, opened at the desk.
    const morning = async (wanted) => {
      await away();
      await wait(4500);
      await quit();
      const said = await home();
      await wait(1500);
      await restart([LAPTOP, DESK]);
      note(STORIES.morning, await watch(wanted, START_MS), ` (${said})`);
      return said;
    };

    await ask({ action: 'setScreenMode', mode });
    const desk = {
      alone: { left: outside.left + 40, top: outside.top + 30, width: 900, height: 640 },
      moved: { left: outside.left + outside.width - 760, top: outside.top + outside.height - 560, width: 740, height: 540 },
      maximized: { left: outside.left + 200, top: outside.top + 100, width: 800, height: 600, state: 'maximized' },
    };
    for (const name of names) {
      const { state, ...at } = desk[name];
      await page.evaluate(options => chrome.windows.create(options), { url: `${web.base}/${name}`, ...at });
      if (state) await place(name, desk[name]);
    }
    await wait(2500);
    const atDesk = await positions(names);

    const note = (story_, result, extra = '') => {
      for (const [name, r] of Object.entries(result)) results.push({ mode, story: story_, name, ...r });
      console.log(`\n${mode === 'auto' ? 'WITH THE EXTENSION' : 'WINDOWS BY ITSELF'}: ${story_}${extra}`);
      for (const [name, r] of Object.entries(result)) console.log(`  ${name.padEnd(10)} wanted ${r.wanted.join(',')}  now ${r.now ? r.now.join(',') : 'gone'}  ${r.back ? `back after ${r.since.toFixed(1)} s` : 'NOT BACK'}`);
    };

    if (brief) {
      const verdict = await morning(atDesk);
      const problems = browser.errors;
      await quit();
      return { problems, verdict };
    }

    // 1-3: away, two windows rearranged on the laptop, and back.
    await away();
    await wait(4500);
    const half = Math.round(laptop.width / 2);
    await place('moved', { left: laptop.left, top: laptop.top, width: half, height: laptop.height - 60 });
    await place('maximized', { left: laptop.left + half, top: laptop.top, width: half, height: laptop.height - 60 });
    await wait(2000);
    const atLaptop = await positions(['moved', 'maximized']);
    let verdict = await home();
    const first = await watch(atDesk);
    const { done } = await ask({ action: 'getScreens' });
    note(STORIES.returns, first, ` (${verdict}${mode === 'auto' ? `; moved by the extension: ${done ? done.count : 0}` : ''})`);
    // The next steps need the right starting point, whoever failed to provide it.
    for (const name of names) if (!first[name].back) await place(name, desk[name]);
    await wait(2000);

    // 4: away again.
    await away();
    note(STORIES.again, await watch(atLaptop));

    // 5: Chrome is closed and opened again while away.
    await quit();
    await restart([LAPTOP]);
    await wait(4000);
    verdict = await home();
    note(STORIES.restarted, await watch(atDesk), ` (${verdict})`);
    for (const name of names) if (!close((await windows())[name].at, atDesk[name])) await place(name, desk[name]);
    await wait(2000);

    // 6: and the next morning.
    const last = await morning(atDesk);
    const problems = browser.errors;
    await quit();
    return { problems, verdict: verdict.endsWith('same') ? last : verdict };
  }

  try {
    const alone = await story('off', BRIEF);
    const helped = await story('auto', false);
    const count = (mode, name, which = () => true) => { const rows = results.filter(r => r.mode === mode && r.story === STORIES[name] && which(r)); return rows.length ? `${rows.filter(r => r.back).length} of ${rows.length}` : '  -   '; };
    console.log(`\n${'windows in their place'.padEnd(50)} ${simulated ? 'simulated' : 'Windows  '}   extension`);
    for (const [label, name, which] of [
      ['the screen returns, window left alone', 'returns', r => r.name === 'alone'],
      ['the screen returns, windows moved in the meantime', 'returns', r => r.name !== 'alone'],
      [STORIES.again, 'again'], [STORIES.restarted, 'restarted'], [STORIES.morning, 'morning'],
    ]) console.log(`${label.padEnd(50)} ${count('off', name, which)}      ${count('auto', name, which)}`);
    console.log('');
    const missed = results.filter(r => r.mode === 'auto' && !r.back);
    check('with the extension every window is in its place, every time', missed.length === 0, missed);
    check('the screens are exactly as they were', alone.verdict.endsWith('same') && helped.verdict.endsWith('same'));
    check('no page reported an error', helped.problems.length === 0, helped.problems);
  } finally {
    if (browser) await browser.ctx.close().catch(() => {});
    if (screens) {
      const last = await screens.end().catch(error => error.message);
      console.log(last);
      check('and so they are at the very end', /^END same/.test(last), last);
    }
    web.close();
  }
};

main(`Live check (${HOW})`, { reopen, eight }[HOW] || measure);
