// Runs every end-to-end test at the same time, each in its own Chrome, and
// prints what failed.    npm run test:e2e    (or: node tests/run-e2e.js pro it)
// AT_ONCE=4 limits how many: each Chrome takes a gigabyte or more.
const { spawn } = require('child_process');
const os = require('os');
const path = require('path');

const ALL = ['consent', 'restart', 'reopen', 'baddays', 'elsewhere', 'choose', 'sites', 'compact', 'library', 'programs', 'layouts', 'apply', 'screens', 'setups', 'devices', 'pro', 'early', 'safety', 'ui', 'it'];
const chosen = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const queue = [...chosen];
const slots = Math.min(queue.length, Number(process.env.AT_ONCE) || os.cpus().length * 3); // they mostly wait
let failed = false;

function next() {
  const name = queue.shift();
  if (!name) return Promise.resolve();
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(__dirname, `e2e-${name}.js`)], { env: process.env });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    child.on('close', code => {
      const lines = output.split('\n').filter(line => /^(FAIL|NOTE)|checks passed$/.test(line) || (code === 2 && line.trim()));
      console.log(lines.join('\n'));
      if (code !== 0) failed = true;
      resolve(next());
    });
  });
}

Promise.all(Array.from({ length: slots }, next)).then(() => {
  console.log(failed ? '\nSome checks failed.' : '\nEverything passed.');
  process.exit(failed ? 1 : 0);
});
