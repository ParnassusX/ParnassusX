// Compiles Sash Programs, helper/windows, with the compiler every Windows has:
//   node tools/build-programs.js
// Writes dist/programs/SashPrograms.exe. It answers only the extension it is built
// for: the one from the store, or until there is one the trial (tools/trial.js).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const CONFIG = require('../lib/config.js');
const TRIAL = require('./trial.js');

const root = path.resolve(__dirname, '..');
const COMPILERS = ['Framework64', 'Framework'].map(folder => path.join(process.env.WINDIR || '', 'Microsoft.NET', folder, 'v4.0.30319', 'csc.exe'));

function build({ out = path.join(root, 'dist', 'programs'), id = CONFIG.extensionId || TRIAL.ID } = {}) {
  const compiler = process.platform === 'win32' ? COMPILERS.find(file => fs.existsSync(file)) : 'mcs'; // elsewhere Mono can at least check it
  if (!compiler) throw new Error('No C# compiler: .NET Framework 4 is missing.');
  fs.mkdirSync(out, { recursive: true });
  const source = path.join(out, 'SashPrograms.cs');
  const text = fs.readFileSync(path.join(root, 'helper', 'windows', 'SashPrograms.cs'), 'utf8');
  if (!text.includes('"EXTENSION_IDS"')) throw new Error('The place for the extension id is gone from SashPrograms.cs.');
  fs.writeFileSync(source, text.replace('"EXTENSION_IDS"', `"${id}"`));
  const exe = path.join(out, 'SashPrograms.exe');
  const option = process.platform === 'win32' ? '/' : '-';
  const result = spawnSync(compiler, [`${option}nologo`, `${option}target:winexe`, `${option}optimize+`, `${option}r:System.Web.Extensions.dll`, `${option}out:${exe}`, source], { encoding: 'utf8' });
  fs.rmSync(source);
  if (result.status !== 0) throw new Error(`${result.stdout}${result.stderr}`);
  return exe;
}

if (require.main === module) {
  const exe = build();
  console.log(`${path.relative(root, exe)}: ${Math.round(fs.statSync(exe).size / 1024)} KB`);
}
module.exports = { build };
