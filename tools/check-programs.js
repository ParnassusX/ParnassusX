// Sash Programs on a real Windows, with real programs: Notepad on a file, a folder, the
// character map (its size is fixed) and another browser. First spoken to directly, then
// through the extension in Chrome. Needs Playwright. It installs itself for this user
// and removes itself at the end. It also closes every Edge, Chrome and Notepad there is:
// only for a machine that nobody is using, as GitHub's are.
//   GITHUB_ACTIONS=true node tools/check-programs.js
const { spawn, spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { check, wait, until, desk, allowing, temporaryFolder, main } = require('../tests/harness.js');
const { build, OUT } = require('./trial-build.js'); // what people will install to try it
const TRIAL = require('./trial.js');

const HOME = path.join(process.env.LOCALAPPDATA || '', 'Sash');
const EXE = path.join(HOME, 'SashPrograms.exe');
const powershell = script => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();

// One question, one process, as Chrome does.
function ask(message) {
  return new Promise((resolve, reject) => {
    const child = spawn(EXE, [`chrome-extension://${TRIAL.ID}/`, '--parent-window=0'], { stdio: ['pipe', 'pipe', 'inherit'] });
    const chunks = [];
    child.stdout.on('data', data => chunks.push(data));
    child.on('error', reject);
    child.on('close', () => {
      const all = Buffer.concat(chunks);
      if (all.length < 4) return reject(new Error('no answer'));
      resolve(JSON.parse(all.subarray(4, 4 + all.readUInt32LE(0)).toString('utf8')));
    });
    const body = Buffer.from(JSON.stringify(message));
    const length = Buffer.alloc(4);
    length.writeUInt32LE(body.length);
    child.stdin.end(Buffer.concat([length, body]));
  });
}

const near = (win, place, sizeToo = true) => Boolean(win) && Math.abs(win.x - place.x) < 0.006 && Math.abs(win.y - place.y) < 0.006 && (!sizeToo || (Math.abs(win.w - place.w) < 0.006 && Math.abs(win.h - place.h) < 0.006));
const brief = win => win && { name: win.name, kind: win.kind, title: win.title, x: win.x, y: win.y, w: win.w, h: win.h, state: win.state };

main('Sash Programs on Windows', async () => {
  if (process.platform !== 'win32' || !process.env.GITHUB_ACTIONS) { console.log('Only on a Windows that nobody is using: it closes the browsers that are open.'); return; }
  const folder = temporaryFolder('sash-folder-');
  const note = path.join(folder, 'shopping-list.txt');
  fs.writeFileSync(note, 'milk\r\n');
  const opened = [];
  const open = (command, args = []) => { const child = spawn(command, args, { detached: true, stdio: 'ignore' }); child.on('error', error => console.log(`${command}: ${error.message}`)); opened.push(child.pid); return child.pid; };
  const closeFolder = () => powershell(`$s = New-Object -ComObject Shell.Application; $s.Windows() | Where-Object { $_.LocationURL -like '*${path.basename(folder)}*' } | ForEach-Object { $_.Quit() }`);
  const close = name => spawnSync('taskkill', ['/f', '/im', name]);

  build();
  const exe = path.join(OUT, 'SashPrograms.exe');
  check('it compiles with the compiler that comes with Windows', fs.existsSync(exe), exe);
  const installed = spawnSync(exe, ['/quiet']);
  const registered = powershell("(Get-ItemProperty 'HKCU:\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.sash.programs').'(default)'");
  check('it installs itself for this user, where Chrome looks for it', installed.status === 0 && fs.existsSync(EXE) && fs.existsSync(registered), { status: installed.status, registered });
  check('and answers only the extension', JSON.parse(fs.readFileSync(registered, 'utf8')).allowed_origins.join() === `chrome-extension://${TRIAL.ID}/`);

  try {
    // ---- What is open ----
    open('notepad.exe', [note]);
    open('charmap.exe');
    open('explorer.exe', [folder]);
    // The first time Windows checks the new file and loads .NET, here while three programs start.
    const time = async () => { const from = Date.now(); const answer = await ask({ do: 'hello' }); return { ms: Date.now() - from, answer }; };
    const [first, next] = [await time(), await time()];
    check('it answers in less than two seconds, a little more the very first time', first.answer.ok && first.ms < 5000 && next.ms < 2000, { first, next: next.ms });
    console.log(`  first answer after ${first.ms} ms, the next after ${next.ms}; monitors: ${JSON.stringify(first.answer.monitors)}`);
    const list = async () => (await ask({ do: 'list' })).windows;
    const find = (windows, what) => windows.find(what);
    const isNote = win => /shopping-list/.test(win.title) && win.kind !== 'folder';
    const isMap = win => /charmap|character map/i.test(`${win.name} ${win.title}`);
    const isFolder = win => win.kind === 'folder' && win.title.includes(path.basename(folder));
    const windows = await until(list, all => [isNote, isMap, isFolder].every(what => all.some(what)), 20000, 500);
    console.log('  seen:', JSON.stringify(windows.map(brief)));
    check('a folder is called by its name', (find(windows, isFolder) || {}).name === path.basename(folder), brief(find(windows, isFolder)));
    check('it sees Notepad, the character map and the folder', [isNote, isMap, isFolder].every(what => windows.some(what)), windows.map(brief));
    check('and not the desktop or the taskbar', !windows.some(win => /Program Manager/.test(win.title)), windows.map(brief));

    // ---- Chosen, moved, put back ----
    const chosen = [isNote, isMap, isFolder].map(what => find(windows, what));
    const { programs } = await ask({ do: 'choose', windows: chosen.map(win => win.window) });
    const kept = JSON.parse(fs.readFileSync(path.join(HOME, 'programs.json'), 'utf8'));
    check('what is chosen is written down on this computer, with the way to start it', programs.length === 3 && programs.every(({ id }) => kept[id] && kept[id].start), kept);
    console.log('  kept:', JSON.stringify(kept));
    check('Notepad comes back with its file', kept[chosen[0].id].with.includes('shopping-list.txt'), kept[chosen[0].id]);
    const { monitor } = chosen[0];
    const places = [
      { id: chosen[0].id, monitor, x: 0, y: 0, w: 0.5, h: 0.6, state: 'normal' },
      { id: chosen[1].id, monitor, x: 0.1, y: 0.4, w: 0.4, h: 0.5, state: 'normal' },
      { id: chosen[2].id, monitor, x: 0.5, y: 0.1, w: 0.5, h: 0.9, state: 'normal' },
    ];
    const moved = await ask({ do: 'open', programs: places, raise: true });
    let now = await list();
    check('each goes exactly to its place', near(find(now, isNote), places[0]) && near(find(now, isFolder), places[2]), { moved: moved.programs, now: now.map(brief) });
    check('one with a fixed size keeps it', near(find(now, isMap), places[1], false) && Math.abs(find(now, isMap).w - chosen[1].w) < 0.006, brief(find(now, isMap)));
    const again = await ask({ do: 'open', programs: places });
    check('a second time there is nothing to do', again.programs.every(({ result }) => result === 'there') && (await list()).length === now.length, again.programs);
    const back = await ask({ do: 'put', windows: moved.programs.filter(({ before }) => before).map(({ before }) => before) });
    now = await list();
    check('and all can go back where they were', back.moved === 3 && near(find(now, isNote), chosen[0]) && near(find(now, isFolder), chosen[2]), { was: chosen.map(brief), now: now.map(brief) });

    // ---- Maximized and minimized ----
    await ask({ do: 'open', programs: [{ ...places[0], state: 'maximized' }] });
    now = await until(list, all => find(all, isNote).state === 'maximized', 3000);
    check('a maximized place maximizes', find(now, isNote).state === 'maximized', brief(find(now, isNote)));
    const small = await ask({ do: 'open', programs: [places[0]] });
    now = await list();
    check('and an ordinary one takes it back', near(find(now, isNote), places[0]) && small.programs[0].before.state === 'maximized', { small: small.programs, now: brief(find(now, isNote)) });

    // ---- Closed, then started again ----
    close('notepad.exe'); close('charmap.exe'); closeFolder();
    await until(list, all => ![isNote, isMap, isFolder].some(what => all.some(what)), 8000, 400);
    const since = Date.now();
    const reopened = await ask({ do: 'open', programs: places, raise: true, seconds: 30 });
    now = await list();
    console.log(`  started again in ${Date.now() - since} ms:`, JSON.stringify(reopened.programs));
    check('closed ones are started, in place, with their file and their folder', reopened.programs.every(({ result }) => result === 'started') && near(find(now, isNote), places[0]) && near(find(now, isFolder), places[2]) && near(find(now, isMap), places[1], false), { reopened: reopened.programs, now: now.map(brief) });

    // ---- A program from the Microsoft Store, twice ----
    // The window of Terminal is the one GitHub's own agent runs in: it is moved, never closed.
    const isTerminal = win => win.kind === 'app' && /terminal/i.test(win.name);
    const terminal = find(await list(), isTerminal);
    if (terminal) {
      await ask({ do: 'choose', windows: [terminal.window] });
      const two = [0, 0.5].map(x => ({ id: terminal.id, monitor, x, y: 0, w: 0.5, h: 0.5, state: 'normal' }));
      const both = await ask({ do: 'open', programs: two, seconds: 25 });
      now = (await list()).filter(isTerminal);
      console.log(`  Terminal is kept as ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(HOME, 'programs.json'), 'utf8'))[terminal.id])}:`, JSON.stringify(both.programs), JSON.stringify(now.map(brief)));
      check('a program from the Microsoft Store is started too, and a second window of it', now.length === 2 && both.programs.map(({ result }) => result).sort().join() === 'moved,started', both.programs);
      check('and both are in place', two.every(place => now.some(win => near(win, place, false))), now.map(brief));
    }

    // ---- Two layouts one after the other ----
    close('charmap.exe');
    await until(list, all => !all.some(isMap), 5000, 300);
    const slow = ask({ do: 'open', programs: [{ ...places[1], x: 0 }], seconds: 30 });
    await wait(900);
    const quick = await ask({ do: 'open', programs: [{ ...places[1], x: 0.3 }], seconds: 30 });
    await slow;
    now = await list();
    check('the second layout counts, and the program is opened once', now.filter(isMap).length === 1 && near(find(now, isMap), { ...places[1], x: 0.3 }, false), { quick: quick.programs, now: now.filter(isMap).map(brief) });

    // ---- What it refuses ----
    const strange = await ask({ do: 'open', programs: [{ id: 'C:\\Windows\\System32\\calc.exe', monitor, x: 0, y: 0, w: 1, h: 1, start: 'calc.exe' }, { id: '0123456789abcdef', monitor, x: 0, y: 0, w: 1, h: 1 }] });
    check('it starts nothing that was not chosen here', strange.programs.every(({ result }) => result === 'unknown'), strange.programs);
    check('it does not know other requests', (await ask({ do: 'run', path: 'calc.exe' })).ok === false);

    // ---- Another browser ----
    const edge = ["$env:ProgramFiles (x86)", process.env['ProgramFiles(x86)']].map(base => path.join(base || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(file => fs.existsSync(file));
    if (edge) {
      open(edge, ['--no-first-run', '--no-default-browser-check', 'https://example.com/']);
      const isEdge = win => /edge/i.test(win.name);
      now = await until(list, all => all.some(isEdge), 20000, 500);
      check('another browser is a program like the others', now.some(isEdge), now.map(brief));
      const one = find(now, isEdge);
      if (one) {
        await ask({ do: 'choose', windows: [one.window] });
        const place = { id: one.id, monitor, x: 0.2, y: 0.05, w: 0.7, h: 0.9, state: 'normal' };
        await ask({ do: 'open', programs: [place] });
        now = await list();
        check('and goes to its place', near(find(now, isEdge), place), brief(find(now, isEdge)));
        console.log('  Edge is kept as', JSON.stringify(JSON.parse(fs.readFileSync(path.join(HOME, 'programs.json'), 'utf8'))[one.id]));
      }
    }

    // ---- Work and private in two browsers: four profiles, each in its place ----
    const google = path.join(process.env.ProgramFiles || '', 'Google', 'Chrome', 'Application', 'chrome.exe');
    const people = [edge, google].filter(file => file && fs.existsSync(file)).flatMap(file => ['Default', 'Profile 1'].map(profile => [file, profile]));
    const isPerson = win => win.kind === 'command' && /\b(edge|chrome)$/i.test(win.name); // "Google Chrome", and with several profiles "Work - Chrome"
    close('msedge.exe'); close('chrome.exe');
    await until(list, all => !all.some(isPerson), 10000, 500);
    for (const home of ['Microsoft\\Edge', 'Google\\Chrome'].map(name => path.join(process.env.LOCALAPPDATA, name, 'User Data'))) { // as on a computer where both are in use
      const [known, used] = ['Local State', 'First Run'].map(name => path.join(home, name));
      fs.mkdirSync(path.join(home, 'Profile 1'), { recursive: true });
      const state = fs.existsSync(known) ? JSON.parse(fs.readFileSync(known, 'utf8')) : {};
      const names = { ...((state.profile || {}).info_cache || {}), 'Profile 1': { name: 'Private' } };
      fs.writeFileSync(known, JSON.stringify({ ...state, profile: { ...state.profile, info_cache: { Default: { name: 'Work' }, ...names }, profiles_created: 2 } }));
      if (!fs.existsSync(path.join(home, 'Profile 1', 'Preferences'))) fs.writeFileSync(path.join(home, 'Profile 1', 'Preferences'), JSON.stringify({ profile: { name: 'Private' } }));
      fs.writeFileSync(used, '');
    }
    for (const [i, [file, profile]] of people.entries()) { open(file, [`--profile-directory=${profile}`, '--new-window', '--no-first-run', '--no-default-browser-check', `https://example.com/?${i}`]); await wait(3000); }
    const persons = async () => (await list()).filter(isPerson);
    const met = await until(persons, all => new Set(all.map(({ id }) => id)).size === people.length, 25000, 700);
    check('two profiles of two browsers are four different programs', people.length === 4 && new Set(met.map(({ id }) => id)).size === 4, { people, met: (await list()).map(win => ({ id: win.id, ...brief(win) })) });
    await ask({ do: 'choose', windows: met.map(({ window }) => window) });
    const corners = [[0, 0], [0.5, 0], [0, 0.45], [0.5, 0.45]];
    const wanted = [...new Map(met.map(win => [win.id, win])).keys()].map((id, i) => ({ id, monitor, x: corners[i][0], y: corners[i][1], w: 0.5, h: 0.45, state: 'normal' }));
    await ask({ do: 'open', programs: wanted });
    const together = all => wanted.every(place => near(all.find(win => win.id === place.id), place));
    check('each goes to its own corner', wanted.length === 4 && together(await until(persons, together, 6000, 500)), (await persons()).map(win => ({ id: win.id, ...brief(win) })));
    close('msedge.exe'); close('chrome.exe');
    await until(persons, all => all.length === 0, 10000, 500);
    const began = Date.now();
    const four = await ask({ do: 'open', programs: wanted });
    console.log(`  ${wanted.length} profiles started in ${Date.now() - began} ms:`, JSON.stringify(four.programs.map(({ name, result }) => [name, result])));
    console.log('  kept as', JSON.stringify(wanted.map(({ id }) => JSON.parse(fs.readFileSync(path.join(HOME, 'programs.json'), 'utf8'))[id])));
    check('closed, all four are started again, each with its profile and in its corner', wanted.length === 4 && together(await until(persons, together, 25000, 700)), (await persons()).map(win => ({ id: win.id, ...brief(win) })));
    close('msedge.exe'); close('chrome.exe');

    // ---- In Chrome ----
    const d = await desk({ extension: allowing(['sessions', 'nativeMessaging'], path.join(OUT, 'estensione')), headed: true });
    try {
      await d.make('/mail', [0, 0, 700, 600]);
      await wait(800);
      await d.ask({ action: 'saveCurrentLayout', presetName: 'Work' });
      const state = await d.ask({ action: 'getProgramsState' });
      check('the extension finds it', state.state === 'ready', state);
      const seen = (await d.ask({ action: 'listPrograms' })).windows || [];
      check('the extension sees the other programs and not its own windows', seen.some(isNote) && seen.some(isFolder) && !seen.some(win => /\/mail|Sash|popup/.test(win.title)), seen.map(({ name, title }) => `${name}: ${title}`));
      const mine = seen.filter(win => isNote(win) || isFolder(win));
      await d.ask({ action: 'choosePrograms', presetName: 'Work', windows: mine.map(({ window }) => window), keep: [] });
      const layout = (await d.ask({ action: 'getPresets' })).presets.Work;
      check('they are in the layout', (layout.programs || []).length === 2, layout.programs);
      close('notepad.exe'); closeFolder();
      await until(list, all => ![isNote, isFolder].some(what => all.some(what)), 8000, 400);
      const applied = await d.ask({ action: 'applyPreset', presetName: 'Work' });
      const done = await d.ask({ action: 'programsDone' });
      now = await list();
      check('applying the layout opens them where they were', done.success && near(find(now, isNote), places[0]) && near(find(now, isFolder), places[2]), { applied, done, now: now.map(brief) });
      await ask({ do: 'open', programs: [{ ...places[0], x: 0.3, y: 0.3 }] });
      await d.ask({ action: 'applyPreset', presetName: 'Work' }); await d.ask({ action: 'programsDone' });
      const undone = await d.ask({ action: 'undoLastApply' });
      now = await list();
      check('Undo puts back the one that had been moved', near(find(now, isNote), { ...places[0], x: 0.3, y: 0.3 }), { undone, now: brief(find(now, isNote)) });
    } finally { await d.close(); }
  } finally {
    close('notepad.exe'); close('charmap.exe'); close('msedge.exe'); closeFolder();
    spawnSync(EXE, ['/remove', '/quiet']);
    const gone = await until(() => fs.existsSync(HOME), exists => !exists, 15000, 500);
    const key = spawnSync('reg', ['query', 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.sash.programs']);
    check('removed, it leaves nothing behind', !gone && key.status !== 0, { left: fs.existsSync(HOME) ? fs.readdirSync(HOME) : [], key: key.status });
    void os;
  }
});
