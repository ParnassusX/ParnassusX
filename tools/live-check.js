// Tries the extension on this computer, with its real screens. Windows only.
//   node tools/live-check.js              a lower resolution for a few seconds
//   node tools/live-check.js unplug       the external monitors off for a few seconds
// It opens a separate Chrome with an empty profile, so the browser in daily use is
// not touched. Two rounds: first with the memory switched off, to see what
// Windows does by itself, then with the extension at work.
// Needs Playwright and Python. CHROME_BIN picks the browser (Chrome itself no longer
// accepts --load-extension: use Chrome for Testing or Chromium).
const { spawn } = require('child_process');
const path = require('path');
const { check, wait, until, start, pages, main } = require('../tests/harness.js');

const HOW = process.argv[2] === 'unplug' ? 'unplug' : 'resolution';
const SECONDS = 6;
const CLOSE_PX = 3; // scaled screens round

// Runs the helper and resolves its three messages as they come.
function changeScreens() {
  const helper = process.env.LIVE_HELPER ? process.env.LIVE_HELPER.split(' ') : ['python', path.join(__dirname, 'live-check.py')];
  const child = spawn(helper[0], [...helper.slice(1), HOW, String(SECONDS)], { stdio: ['ignore', 'pipe', 'inherit'] });
  let text = '';
  child.stdout.on('data', (data) => { text += data; });
  const ended = new Promise(resolve => child.on('close', resolve));
  const said = async (word) => {
    const line = await until(() => text.split(/\r?\n/).find(l => l.startsWith(word) || l.startsWith('NOTHING')), Boolean, 30000, 20);
    if (!line || line.startsWith('NOTHING')) throw new Error(line || `the helper never said ${word}`);
    return line;
  };
  return { changed: said('CHANGED'), restored: said('RESTORED'), others: said('OTHERS'), ended };
}

main('Live check', async () => {
  if (process.platform !== 'win32' && !process.env.LIVE_HELPER) throw new Error('This check works on Windows only.');
  const web = await pages();
  const browser = await start({ headed: true });
  try {
    const page = await browser.openPage('popup.html', 380, 560);
    const ask = message => browser.send(page, message);
    const displays = await page.evaluate(() => chrome.system.display.getInfo());
    const mainScreen = displays.find(d => d.isPrimary);
    const other = displays.find(d => !d.isPrimary) || mainScreen;
    console.log('version', (await page.evaluate(() => navigator.userAgent)).match(/Chrome\/[\d.]+/)[0]);
    for (const d of displays) console.log(`screen ${d.isPrimary ? 'main ' : 'other'} ${JSON.stringify(d.bounds)} work area ${JSON.stringify(d.workArea)} internal ${d.isInternal} name "${d.name}"`);

    // Four windows: three on the screen that will change, one on the main one.
    const { left, top, width, height } = other.workArea;
    const home = {
      corner: { left: left + 40, top: top + 30, width: 900, height: 640 },
      edge: { left: left + width - 760, top: top + height - 560, width: 740, height: 540 }, // out of sight when the screen shrinks
      maximized: { left: left + 200, top: top + 100, width: 800, height: 600, state: 'maximized' },
      main: { left: mainScreen.workArea.left + 60, top: mainScreen.workArea.top + 50, width: 820, height: 560 },
    };
    const ids = {};
    for (const [name, { state, ...at }] of Object.entries(home)) {
      ids[name] = await page.evaluate(options => chrome.windows.create(options).then(w => w.id), { url: `${web.base}/${name}`, ...at });
    }
    const windows = async () => {
      const all = new Map((await page.evaluate(() => chrome.windows.getAll())).map(w => [w.id, w]));
      return Object.fromEntries(Object.entries(ids).map(([name, id]) => { const w = all.get(id); return [name, [w.left, w.top, w.width, w.height, w.state]]; }));
    };
    const settle = async () => {
      for (const [name, { state, ...at }] of Object.entries(home)) {
        await page.evaluate(([id, options]) => chrome.windows.update(id, { state: 'normal' }).then(() => chrome.windows.update(id, options)), [ids[name], at]);
        if (state) await page.evaluate(([id, s]) => chrome.windows.update(id, { state: s }), [ids[name], state]);
      }
      await wait(2500);
      return windows();
    };
    const close = (a, b) => a[4] === b[4] && [0, 1, 2, 3].every(i => Math.abs(a[i] - b[i]) <= CLOSE_PX);

    async function round(mode) {
      await ask({ action: 'setScreenMode', mode });
      const before = await settle();
      if (mode === 'auto') await until(() => ask({ action: 'getScreens' }), s => s.setups[0] && s.setups[0].places.length >= 4);
      const helper = changeScreens();
      await helper.changed;
      await wait((SECONDS - 1) * 1000);
      const during = await windows();
      const verdict = await helper.restored;
      const restoredAt = Date.now();
      let backAt = null;
      let after = await windows();
      while (Date.now() - restoredAt < 7000) {
        after = await windows();
        const back = Object.keys(before).every(name => close(after[name], before[name]));
        if (!back) backAt = null;
        else if (!backAt) backAt = Date.now() - restoredAt;
        await wait(100);
      }
      const others = await helper.others;
      await helper.ended;
      console.log(`\n${mode === 'auto' ? 'With the extension' : 'Windows by itself'} (${HOW}): ${verdict}; ${others}`);
      for (const name of Object.keys(before)) console.log(`  ${name.padEnd(10)} ${before[name].join(',')}  ->  ${during[name].join(',')}  ->  ${after[name].join(',')}  ${close(after[name], before[name]) ? 'back' : 'NOT BACK'}`);
      return { before, during, after, backAt, verdict, back: Object.keys(before).filter(name => close(after[name], before[name])).length };
    }

    const alone = await round('off');
    const helped = await round('auto');
    const { done } = await ask({ action: 'getScreens' });
    console.log(`\nWindows alone put back ${alone.back} of 4. With the extension ${helped.back} of 4, ${helped.backAt === null ? 'never all together' : `all in place after ${(helped.backAt / 1000).toFixed(1)} s`}. Moved by the extension: ${done ? done.count : 0}.`);

    check('the screens are exactly as they were', alone.verdict.endsWith('same') && helped.verdict.endsWith('same'), [alone.verdict, helped.verdict]);
    check('the change moved at least one window, so there was something to put back', Object.keys(helped.before).some(name => !close(helped.during[name], helped.before[name])), helped.during);
    check('with the extension every window is back', helped.back === 4, helped.after);
    check('no page reported an error', browser.errors.length === 0, browser.errors);
  } finally {
    await browser.ctx.close();
    web.close();
  }
});
