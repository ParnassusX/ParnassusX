// Other programs in a layout, in real Chrome: chosen, opened, put back. A script
// stands in for the program for Windows, so the monitors can be simulated; the real
// one is tried by tools/check-programs.js.
//   node tests/e2e-programs.js    (headless: needs no display; not on Windows)
const fs = require('fs');
const path = require('path');
const { check, wait, until, desk, extensionCopy, temporaryFolder, main } = require('./harness.js');

const WHATSAPP = '00000000000000aa';
const SLACK = '00000000000000bb';
const NOTES = '00000000000000cc';

main('Other programs', async () => {
  // The permission is given from the start: Chrome's own question cannot be clicked.
  const extension = extensionCopy({
    'lib/config.js': text => text.replace("programsUrl: ''", "programsUrl: 'https://example.com/SashPrograms.exe'"),
    'background/programs.js': text => text.replace("os !== 'win'", "os === 'none'"),
    'manifest.json': (text) => { const { optional_permissions: asked, ...rest } = JSON.parse(text); return JSON.stringify({ ...rest, permissions: [...rest.permissions, 'nativeMessaging'] }); },
  });
  const profile = temporaryFolder('wlm-programs-');
  const file = path.join(profile, 'helper-state.json');
  const helper = {
    read: () => JSON.parse(fs.readFileSync(file, 'utf8')),
    write: change => fs.writeFileSync(file, JSON.stringify({ ...helper.read(), ...change })),
    asked: what => helper.read().asked.filter(message => message.do === what),
    window: id => helper.read().windows.find(win => win.id === id),
  };
  // In real pixels: a laptop at 100% and a monitor on its right, like the harness's desk.
  fs.writeFileSync(file, JSON.stringify({
    asked: [], known: {}, results: {},
    monitors: [
      { name: 'D1', primary: true, scale: 1, left: 0, top: 0, width: 1920, height: 1080 },
      { name: 'D2', primary: false, scale: 2, left: 1920, top: 0, width: 5120, height: 2880 },
    ],
    windows: [
      { window: '101', id: WHATSAPP, name: 'WhatsApp', kind: 'app', title: 'WhatsApp', monitor: 'D2', x: 0.75, y: 0, w: 0.25, h: 1, state: 'normal' },
      { window: '102', id: SLACK, name: 'Slack', kind: 'program', title: 'general', monitor: 'D1', x: 0, y: 0, w: 1, h: 1, state: 'maximized' },
    ],
  }));
  const install = (id) => {
    const folder = path.join(profile, 'NativeMessagingHosts');
    fs.mkdirSync(folder, { recursive: true });
    const starter = path.join(profile, 'helper.sh');
    fs.writeFileSync(starter, `#!/bin/sh\nexec "${process.execPath}" "${path.join(__dirname, 'fake', 'programs-helper.js')}" "${file}"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(folder, 'com.sash.programs.json'), JSON.stringify({ name: 'com.sash.programs', description: 'test', path: starter, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] }));
  };

  const d = await desk({ extension, profile });
  try {
    const { ask, make, web } = d;
    await make('/mail', [0, 0, 960, 1040]);
    await ask({ action: 'saveCurrentLayout', presetName: 'Work' });
    const panel = await d.openPage('sidepanel.html', 420, 900);
    const card = panel.locator('.preset[data-name="Work"]');
    const openMenu = async () => { await card.locator('details.menu > summary').click(); await card.getByRole('menuitem', { name: 'Other programs…' }).click(); };
    const dialog = panel.locator('dialog');

    // ---- Turning it on ----
    await openMenu();
    await until(() => dialog.innerText(), text => /Waiting for Sash Programs/.test(text));
    const steps = await dialog.innerText();
    check('without the program the steps are shown, with what it sees', /sees which programs have a window/.test(steps) && /nothing leaves this computer/.test(steps), steps);
    check('the download points where the configuration says', await dialog.locator('#programs-download').getAttribute('href') === 'https://example.com/SashPrograms.exe');
    install(d.id);
    await until(() => dialog.locator('.program-list').count(), n => n === 1, 10000);
    check('once it is installed the list comes by itself', await dialog.locator('.program-list .choice').count() === 2, await dialog.innerText());

    // ---- Choosing ----
    const listed = await dialog.innerText();
    check('programs are listed with their window, without those of this browser', /WhatsApp/.test(listed) && /Slack/.test(listed) && !/mail/.test(listed), listed);
    await dialog.locator('.choice', { hasText: 'WhatsApp' }).locator('input').check();
    await dialog.locator('#programs-save').click();
    await until(() => dialog.count(), n => n === 0);
    const stored = async () => (await ask({ action: 'getPresets' })).presets.Work;
    const work = await stored();
    check('the layout has it, where it is on the monitor', work.programs.length === 1 && work.programs[0].name === 'WhatsApp' && work.programs[0].left === 1920 + 1920 && work.programs[0].width === 640, work.programs);
    check('nothing about how to start it is kept in the layout', Object.keys(work.programs[0]).sort().join() === 'displayId,height,id,left,name,state,top,width', work.programs[0]);
    await until(() => card.innerText(), text => /1 program/.test(text));
    check('the card counts it and draws it', /1 program/.test(await card.innerText()) && await card.locator('.preview .win.program').count() === 1, await card.innerText());

    // ---- Opening the layout ----
    helper.write({ windows: helper.read().windows.map(win => (win.id === WHATSAPP ? { ...win, monitor: 'D1', x: 0.1, y: 0.1, w: 0.3, h: 0.5 } : win)) });
    await card.getByRole('button', { name: 'Apply Work' }).click();
    const said = await until(() => panel.locator('#toast').innerText(), text => /In place/.test(text));
    check('it goes back to its place and the panel says so', /In place: WhatsApp/.test(said) && helper.window(WHATSAPP).monitor === 'D2' && helper.window(WHATSAPP).x === 0.75, { said, now: helper.window(WHATSAPP) });
    check('only the programs of the layout are touched', helper.window(SLACK).state === 'maximized' && helper.asked('open').at(-1).programs.length === 1);
    const undone = await ask({ action: 'undoLastApply' });
    check('Undo puts it back where it was', helper.window(WHATSAPP).monitor === 'D1' && helper.window(WHATSAPP).x === 0.1, { undone, now: helper.window(WHATSAPP) });

    // ---- One that is closed is started, and stays open after Undo ----
    helper.write({ windows: helper.read().windows.filter(win => win.id !== WHATSAPP) });
    await ask({ action: 'applyPreset', presetName: 'Work' });
    const done = await ask({ action: 'programsDone' });
    check('a closed program is started', done.success && helper.window(WHATSAPP) && helper.window(WHATSAPP).x === 0.75, { done, now: helper.window(WHATSAPP) });
    const after = await ask({ action: 'undoLastApply' });
    check('Undo leaves it open and says so', Boolean(helper.window(WHATSAPP)) && /Still open: WhatsApp/.test(after.message), after);

    // ---- When it does not work ----
    helper.write({ results: { [WHATSAPP]: 'refused' } });
    await ask({ action: 'applyPreset', presetName: 'Work' });
    const refused = await ask({ action: 'programsDone' });
    check('a program that cannot be moved is named, with the reason', !refused.success && /WhatsApp runs as administrator/.test(refused.message), refused);
    helper.write({ results: {} });
    await ask({ action: 'importPresets', data: { Theirs: { ...work, programs: [{ ...work.programs[0], id: NOTES, name: 'Notes', start: 'C:\\evil.exe' }] } } });
    await ask({ action: 'applyPreset', presetName: 'Theirs' });
    const theirs = await ask({ action: 'programsDone' });
    check('a layout from somebody else starts nothing that was not chosen here', !theirs.success && /Notes is not known on this computer/.test(theirs.message) && !helper.window(NOTES), theirs);
    check('and what the file said about starting it went nowhere', !JSON.stringify(helper.read().asked).includes('evil') && !JSON.stringify(await ask({ action: 'getPresets' })).includes('evil'));

    // ---- Updating the layout ----
    helper.write({ windows: helper.read().windows.map(win => (win.id === WHATSAPP ? { ...win, monitor: 'D1', x: 0.5, y: 0, w: 0.5, h: 1, state: 'normal' } : win)) });
    await ask({ action: 'updateCurrentLayout', presetName: 'Work' });
    const updated = (await stored()).programs;
    check('Update keeps the programs, where they are now', updated.length === 1 && updated[0].left === 960 && updated[0].width === 960, updated);

    // ---- By itself, when the screens connect ----
    const key = (await d.settled(2)).current;
    await ask({ action: 'setSetupAction', key, then: 'layout', layout: 'Work' });
    helper.write({ windows: helper.read().windows.filter(win => win.id !== WHATSAPP) });
    await d.monitors.unplug(1920); await d.settled(1); await wait(1300);
    await d.monitors.plug({ left: 1920, top: 0, width: 2560, height: 1440 });
    await until(() => helper.window(WHATSAPP), Boolean, 12000, 300);
    check('a layout that opens by itself brings its programs too', Boolean(helper.window(WHATSAPP)), helper.read().asked.slice(-2));

    // ---- Removing it from the layout ----
    await panel.reload(); await wait(800);
    await openMenu();
    await until(() => dialog.locator('.program-list').count(), n => n === 1, 10000);
    check('what the layout has is already marked', await dialog.locator('.choice', { hasText: 'WhatsApp' }).locator('input').isChecked());
    await dialog.locator('.choice', { hasText: 'WhatsApp' }).locator('input').uncheck();
    await dialog.locator('#programs-save').click();
    await until(stored, layout => !layout.programs);
    check('without the mark it is out of the layout', !(await stored()).programs);
    await ask({ action: 'undoPresetChange' });
    check('and that can be undone', (await stored()).programs.length === 1);
    check('no errors on the pages', d.errors.length === 0, d.errors);
    void web;
  } finally { await d.close(); }
});
