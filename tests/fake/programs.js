// The program for Windows is not there on Linux: this puts programs-helper.js in its
// place, in the profile of the browser under test.
const fs = require('fs');
const path = require('path');

const WHATSAPP = '00000000000000aa';
const SLACK = '00000000000000bb';
const NOTES = '00000000000000cc'; // nobody has it

// Changes to the extension under test (extensionCopy in ../harness.js): the feature is
// offered, on any system.
const OFFERED = {
  'lib/config.js': text => text.replace("programsUrl: ''", "programsUrl: 'https://example.com/SashPrograms.exe'"),
  'background/programs.js': text => text.replace("os !== 'win'", "os === 'none'"),
};

function standIn(profile) {
  const file = path.join(profile, 'helper-state.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  // In real pixels: a laptop at 100% and a monitor at 200% on its right, which are the
  // desk of the harness for Chrome.
  fs.writeFileSync(file, JSON.stringify({
    asked: [], known: {}, results: {},
    monitors: [
      { name: 'D1', primary: true, scale: 1, left: 0, top: 0, width: 1920, height: 1080 },
      { name: 'D2', primary: false, scale: 2, left: 1920, top: 0, width: 5120, height: 2880 },
    ],
    windows: [
      { window: '101', id: WHATSAPP, name: 'WhatsApp', kind: 'app', title: 'WhatsApp', monitor: 'D2', x: 0.75, y: 0, w: 0.25, h: 1, state: 'normal' },
      { window: '102', id: SLACK, name: 'Slack', kind: 'program', title: 'general', monitor: 'D1', x: 0, y: 0, w: 1, h: 1, state: 'maximized' },
      { window: '103', id: '00000000000000dd', name: 'Registry Editor', kind: 'program', title: 'Registry Editor', monitor: 'D1', x: 0, y: 0, w: 0.5, h: 0.5, state: 'normal', refused: true },
    ],
  }));
  return {
    read,
    write: change => fs.writeFileSync(file, JSON.stringify({ ...read(), ...change })),
    asked: what => read().asked.filter(message => message.do === what),
    window: id => read().windows.find(win => win.id === id),
    // From now on Chrome finds it.
    install: (extensionId) => {
      const folder = path.join(profile, 'NativeMessagingHosts');
      const starter = path.join(profile, 'helper.sh');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(starter, `#!/bin/sh\nexec "${process.execPath}" "${path.join(__dirname, 'programs-helper.js')}" "${file}"\n`, { mode: 0o755 });
      fs.writeFileSync(path.join(folder, 'com.sash.programs.json'), JSON.stringify({ name: 'com.sash.programs', description: 'test', path: starter, type: 'stdio', allowed_origins: [`chrome-extension://${extensionId}/`] }));
    },
  };
}

module.exports = { standIn, OFFERED, WHATSAPP, SLACK, NOTES };
