// What Chrome has written down to open again at its next start: the newest Session_* file of
// a profile, one line for each command, without those about time and size. For finding out
// why a window did not come back (e2e-sites.js).
const fs = require('fs');
const path = require('path');

const NAMES = { 0: 'tab in window', 2: 'tab position', 6: 'page', 7: 'page shown', 8: 'tab shown', 9: 'window', 12: 'pinned', 16: 'tab closed', 17: 'window closed', 20: 'window in front', 24: 'pages forgotten', 255: 'complete' };

function commands(file) {
  const bytes = fs.readFileSync(file);
  const lines = [];
  for (let at = 8; at + 3 <= bytes.length;) { // after "SNSS" and the version: size, command, what about
    const size = bytes.readUInt16LE(at);
    if (!size || at + 2 + size > bytes.length) break;
    const id = bytes[at + 2];
    const body = bytes.subarray(at + 3, at + 2 + size);
    at += 2 + size;
    if (!NAMES[id]) continue;
    const number = i => (body.length >= 4 * i + 4 ? body.readInt32LE(4 * i) : '');
    lines.push(id === 6 ? `page ${number(1)} ${number(2)} ${body.subarray(16, 16 + Math.max(0, number(3)))}` : `${NAMES[id]} ${number(0)} ${number(1)}`);
  }
  return lines;
}

// The lines about the tabs that have shown this page, and about their windows.
function historyOf(profile, page) {
  const folder = path.join(profile, 'Default', 'Sessions');
  return fs.readdirSync(folder).filter(name => name.startsWith('Session_')).sort().flatMap((name) => {
    const lines = commands(path.join(folder, name));
    const ids = new Set(lines.filter(line => line.startsWith('page ') && line.includes(page)).map(line => line.split(' ')[1]));
    for (const line of lines) { const [, win, tab] = line.match(/^tab in window (\d+) (\d+)$/) || []; if (ids.has(tab)) ids.add(win); }
    return [`${name}: ${lines.length} commands`, ...lines.flatMap((line, i) => (line.startsWith('complete') || line.split(' ').some(word => ids.has(word)) ? [`${i} ${line}`] : []))];
  });
}

module.exports = { historyOf };
