// Does the extension do anything that Windows does not already do? Asked on this
// computer, with its real screens.
//   node tools/live-check.js              a lower resolution, back and forth
//   node tools/live-check.js unplug       the external monitor off and on
//   node tools/live-check.js simulated    simulated monitors, to try this script
// It opens a separate Chrome with an empty profile: the browser in daily use is not
// touched. The same story is told twice, first with the memory switched off, to see
// what Windows does by itself, then with the extension at work:
//   1. three windows on the external screen, then it goes away
//   2. on the laptop one window is left alone, two are rearranged
//   3. the screen returns
//   4. it goes away again: is the laptop as it was left?
//   5. Chrome is closed and opened again, then the screen returns
// Needs Playwright, and Python for the real screens. CHROME_BIN picks the browser
// (Chrome itself no longer accepts --load-extension: use Chrome for Testing).
const { spawn } = require('child_process');
const path = require('path');
const { LAPTOP, DESK, check, wait, until, start, pages, temporaryFolder, main } = require('../tests/harness.js');

const HOW = ['unplug', 'simulated'].includes(process.argv[2]) ? process.argv[2] : 'resolution';
const CLOSE_PX = 3; // scaled screens round
const WATCH_MS = 7000;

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

main(`Live check (${HOW})`, async () => {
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
  const place = async (name, { state = 'normal', ...at }) => {
    const { id } = (await windows())[name];
    await page.evaluate(([i, bounds, s]) => chrome.windows.update(i, { state: 'normal' }).then(() => chrome.windows.update(i, bounds)).then(() => (s === 'normal' ? null : chrome.windows.update(i, { state: s }))), [id, at, state]);
  };
  const close = (a, b) => a && b && a[4] === b[4] && [0, 1, 2, 3].every(i => Math.abs(a[i] - b[i]) <= CLOSE_PX);
  // Watches until time is up; says which windows are where they should be, and since when.
  const watch = async (wanted) => {
    const from = Date.now();
    const since = {};
    let now = {};
    while (Date.now() - from < WATCH_MS) {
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

  async function story(mode) {
    const profile = temporaryFolder('wlm-profile-');
    await open(profile, [LAPTOP, DESK]);
    const displays = await page.evaluate(() => chrome.system.display.getInfo());
    const laptop = displays.find(d => d.isPrimary).workArea;
    const outside = (displays.find(d => !d.isPrimary) || displays[0]).workArea;
    if (mode === 'off') for (const d of displays) console.log(`${d.isPrimary ? 'main' : 'external'} screen ${JSON.stringify(d.bounds)}`);
    const away = simulated
      ? async () => { // Windows would squeeze everything onto the laptop
        await browser.monitors.unplug(DESK.left);
        for (const [i, name] of ['alone', 'moved', 'maximized'].entries()) await place(name, { left: 20 + 40 * i, top: 20 + 40 * i, width: 900, height: 640 });
      }
      : screens.away;
    const home = simulated ? async () => { await browser.monitors.plug(DESK); return 'HOME same'; } : screens.home;

    await ask({ action: 'setScreenMode', mode });
    const names = ['alone', 'moved', 'maximized'];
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
    note('the screen returns', first, ` (${verdict}${mode === 'auto' ? `; moved by the extension: ${done ? done.count : 0}` : ''})`);
    // The next steps need the right starting point, whoever failed to provide it.
    for (const name of names) if (!first[name].back) await place(name, desk[name]);
    await wait(2000);

    // 4: away again.
    await away();
    note('away again, the laptop as it was left', await watch(atLaptop));

    // 5: Chrome is closed and opened again while away.
    await browser.ctx.close();
    await open(profile, [LAPTOP], ['--restore-last-session']);
    await until(windows, all => names.every(name => name in all), 8000);
    await wait(4000);
    verdict = await home();
    note('Chrome restarted, then the screen returns', await watch(atDesk), ` (${verdict})`);
    const problems = browser.errors;
    await browser.ctx.close();
    browser = null;
    return { problems, verdict };
  }

  try {
    const alone = await story('off');
    const helped = await story('auto');
    const count = (mode, story_, which = () => true) => { const rows = results.filter(r => r.mode === mode && r.story === story_ && which(r)); return `${rows.filter(r => r.back).length} of ${rows.length}`; };
    const [returns, again, restarted] = [...new Set(results.map(r => r.story))];
    console.log(`\n${'windows in their place'.padEnd(52)} ${simulated ? 'nobody' : 'Windows'}   extension`);
    for (const [label, story_, which] of [
      ['screen returns, window left alone', returns, r => r.name === 'alone'],
      ['screen returns, windows moved in the meantime', returns, r => r.name !== 'alone'],
      ['away again, laptop as it was left', again],
      ['screen returns after Chrome was restarted', restarted],
    ]) console.log(`${label.padEnd(52)} ${count('off', story_, which)}    ${count('auto', story_, which)}`);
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
});
