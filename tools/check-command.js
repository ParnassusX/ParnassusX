// On Windows: the command that Sash shows for a shortcut or a scheduled task, run for real,
// also from a .bat file. "chrome" is found by Windows in its App Paths, where Chrome signs
// itself up when it is installed: here the browser of the tests takes that place, for the
// whole computer, so this runs only on GitHub's machines, which are thrown away.
//   EXTENSION_DIR=dist/extension node tools/check-command.js
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { check, wait, until, start, pages, temporaryFolder, main } = require('../tests/harness.js');

// Programs with administrator's rights, as here, do not read the user's own list in HKCU.
const KEY = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe';

main('The command for Windows', async () => {
  if (process.platform !== 'win32' || !process.env.GITHUB_ACTIONS) throw new Error('only on a Windows machine of GitHub');
  const executable = process.env.CHROME_BIN || require('playwright').chromium.executablePath();
  // Without --user-data-dir a second start goes to the one that is running only if that uses
  // the folder Chrome takes by itself.
  const profile = path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome for Testing', 'User Data');
  const web = await pages();
  execFileSync('reg', ['add', KEY, '/ve', '/d', executable, '/f'], { stdio: 'ignore' });
  const b = await start({ profile, headed: true });
  try {
    const page = await b.openPage('popup.html');
    const ask = message => b.send(page, message);
    const open = () => page.evaluate(base => chrome.tabs.query({}).then(ts => ts.map(t => t.url || t.pendingUrl).filter(u => u.startsWith(base)).map(u => u.slice(base.length))), web.base);
    const layout = file => ({ displays: [], windows: [{ left: 60, top: 60, width: 800, height: 600, tabs: [{ url: web.base + file, active: true }] }] });
    await ask({ action: 'savePreset', presetName: 'Inizio giornata & più', layoutData: layout('/one') });
    await ask({ action: 'savePreset', presetName: 'Sera', layoutData: layout('/two') });
    const { links } = await ask({ action: 'getLinks' });
    // As written by showLink() in sidepanel.js.
    const command = name => `cmd /c start chrome "chrome-extension://${b.id}/open.html#${links.find(link => link.name === name).code}"`;

    execSync(command('Inizio giornata & più'));
    await until(open, now => now.includes('/one'), 20000);
    const running = () => execSync('powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'chrome.exe\'\\" | Where-Object { $_.CommandLine -notmatch \'--type=\' } | ForEach-Object { $_.CommandLine }"').toString().trim();
    check('the command opens the layout in the Chrome that is running', (await open()).includes('/one'), { open: await open(), command: command('Inizio giornata & più'), running: running() });

    const bat = path.join(temporaryFolder('wlm-bat-'), 'sera.bat');
    fs.writeFileSync(bat, `@echo off\r\n${command('Sera')}\r\n`);
    execFileSync('cmd', ['/c', bat]);
    await until(open, now => now.includes('/two'), 20000);
    check('and from a .bat file', (await open()).includes('/two'), await open());
    await wait(500);
  } finally {
    await b.ctx.close();
    web.close();
  }
});
