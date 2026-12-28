// Is the website online what is in site/? Asked as a stranger would: no login, no
// cookies. Every page and picture has to be the same, with the strict headers.
//   node tools/check-live-site.js [address] [minutes to wait for a new version]
const fs = require('fs');
const path = require('path');
const CONFIG = require('../lib/config.js');
const { HOSTING } = require('./build-site.js');

const root = path.join(__dirname, '..', 'site');
const base = (process.argv[2] || CONFIG.siteUrl).replace(/\/$/, '');
const patience = Number(process.argv[3] || 0) * 60000;
const files = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
const get = (url, options) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000), ...options });

async function look() {
  const problems = [];
  const wanted = files('').filter(name => name !== 'vercel.json');
  await Promise.all(wanted.map(async (name) => {
    const answer = await get(`${base}/${name}`);
    if (answer.status !== 200) return problems.push(`${name}: answers ${answer.status}${answer.headers.get('location') ? `, sends to ${new URL(answer.headers.get('location'), base).host}` : ''}`);
    const online = Buffer.from(await answer.arrayBuffer());
    if (!online.equals(fs.readFileSync(path.join(root, name)))) problems.push(`${name}: not the version in site/`);
    for (const { key, value } of HOSTING.headers[0].headers) if (answer.headers.get(key) !== value) problems.push(`${name}: ${key} is "${answer.headers.get(key)}"`);
    if (!answer.headers.get('strict-transport-security')) problems.push(`${name}: no strict-transport-security`);
    if (answer.headers.get('set-cookie')) problems.push(`${name}: sets a cookie`);
  }));
  for (const folder of ['/', '/it/']) if ((await get(base + folder)).status !== 200) problems.push(`${folder} does not open`);
  const missing = await get(`${base}/no/such/page`);
  if (missing.status !== 404 || !(await missing.text()).includes('This page is not here')) problems.push(`a wrong address answers ${missing.status}`);
  const open = await get(base.replace('https:', 'http:') + '/');
  if (![301, 307, 308].includes(open.status) || !String(open.headers.get('location')).startsWith('https:')) problems.push('http is not sent to https');
  for (const secret of ['vercel.json', '../lib/config.js', '.git/config', 'docs/MONETIZATION.md']) {
    const answer = await get(`${base}/${secret}`);
    if (answer.status === 200) problems.push(`${secret} can be read`);
  }
  return { problems, count: wanted.length };
}

(async () => {
  if (!base) throw new Error('No address: fill in siteUrl in lib/config.js, or pass one.');
  const end = Date.now() + patience;
  let result = await look();
  while (result.problems.length && Date.now() < end) { await new Promise(resolve => setTimeout(resolve, 10000)); result = await look(); }
  if (result.problems.length) { console.error(`${base}:\n` + result.problems.map(p => `  - ${p}`).join('\n')); process.exit(1); }
  console.log(`${base}: ${result.count} files, all public and the same as in site/, with the strict headers.`);
})().catch((error) => { console.error(error.message, error.cause ? error.cause.message : ''); process.exit(1); });
