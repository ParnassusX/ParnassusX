const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { shippedFiles, shippedManifest, contents, problems, zip } = require('../tools/package.js');
const CONFIG = require('../lib/config.js');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const shipped = new Set(shippedFiles());

test('every file the extension mentions is in the package', () => {
  const needed = new Set();
  JSON.stringify(JSON.parse(read('manifest.json')), (key, value) => {
    if (typeof value === 'string' && /\.(js|html|png)$/.test(value)) needed.add(value);
    return value;
  });
  for (const match of read('background.js').match(/importScripts\(([\s\S]*?)\);/)[1].matchAll(/'([^']+)'/g)) needed.add(match[1]);
  for (const page of ['popup.html', 'sidepanel.html', 'welcome.html', 'open.html']) {
    needed.add(page);
    for (const match of contents(page).toString().matchAll(/\b(?:src|href)="([^"#:]+)"/g)) needed.add(match[1]);
  }
  for (const script of ['sidepanel.js', 'sidepanel-library.js', 'background.js', 'welcome.js']) {
    for (const match of read(script).matchAll(/(?:fetch|getURL)\(['`]([^'`#]+)/g)) needed.add(match[1]);
  }
  assert.deepEqual([...needed].filter(file => !shipped.has(file)), []);
  assert.ok(needed.size > 25, 'the search itself still works');
});

test('the way to install Sash Programs ships only when there is something to download', () => {
  assert.ok(!shipped.has('sidepanel-programs.js') && !contents('sidepanel.html').includes('sidepanel-programs'));
  const offered = { ...CONFIG, programsUrl: 'https://x.test/SashPrograms.exe' };
  assert.ok(shippedFiles(offered).includes('sidepanel-programs.js') && contents('sidepanel.html', offered).includes('sidepanel-programs.js'));
  assert.deepEqual([shippedManifest(), shippedManifest(offered)].map(manifest => manifest.optional_permissions), [['sessions'], ['sessions', 'nativeMessaging']]);
});

test('nothing that is not needed is in the package', () => {
  for (const file of shipped) assert.doesNotMatch(file, /^(tests|tools|docs|site|store|dist|node_modules)\/|\.md$|package\.json/);
});

test('a half configured sale is refused', () => {
  assert.deepEqual(problems({ ...CONFIG, checkoutUrl: '', productId: '' }), [], 'early access is a valid state');
  assert.match(problems({ ...CONFIG, checkoutUrl: 'https://x.test', productId: '' })[0], /only one of/);
  const sale = { ...CONFIG, checkoutUrl: 'https://x.test', productId: 'p', sellerName: '', contactEmail: '' };
  assert.equal(problems(sale).length, 2, 'seller and contact are missing');
  assert.deepEqual(problems({ ...sale, sellerName: 'A', contactEmail: 'a@b.test' }), []);
  assert.match(problems({ ...CONFIG, brand: 'Other' })[0], /does not start with "Other"/);
});

test('the package asks for Gumroad only when there is something to buy', () => {
  const early = shippedManifest({ ...CONFIG, checkoutUrl: '', productId: '', siteUrl: '' });
  assert.doesNotMatch(JSON.stringify(early), /https?:/, 'no address of any kind');
  assert.deepEqual(early.permissions, ['tabs', 'storage', 'system.display', 'sidePanel', 'alarms']);
  const sale = shippedManifest({ ...CONFIG, checkoutUrl: 'https://x.test', productId: 'p', siteUrl: 'https://site.test' });
  assert.deepEqual(sale.optional_host_permissions, [`${new URL(CONFIG.verifyUrl).origin}/*`]);
  assert.equal(sale.homepage_url, 'https://site.test');
  assert.match(early.content_security_policy.extension_pages, /default-src 'none'.*connect-src 'self';/, 'Chrome lets it contact nobody');
  assert.match(sale.content_security_policy.extension_pages, new RegExp(`connect-src 'self' ${new URL(CONFIG.verifyUrl).origin};`), 'only Gumroad');
  const { optional_host_permissions, homepage_url, ...rest } = sale;
  assert.deepEqual({ ...rest, content_security_policy: null }, { ...early, content_security_policy: null }, 'nothing else differs');
});

test('the zip is readable by an ordinary unzip and holds the same bytes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlm-zip-'));
  const files = ['manifest.json', 'icons/icon16.png', 'locales/it.js'].map(name => ({ name, data: fs.readFileSync(path.join(root, name)) }));
  const archive = path.join(dir, 'a.zip');
  const out = path.join(dir, 'out');
  fs.writeFileSync(archive, zip(files));
  fs.mkdirSync(out);
  // Whatever this computer has: Python under either name, or the tar that comes
  // with Windows and macOS, which also opens zip files.
  const script = 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])';
  const opened = [['python3', '-I', '-c', script, archive, out], ['python', '-I', '-c', script, archive, out], ['tar', '-xf', archive, '-C', out]]
    .find(([command, ...args]) => spawnSync(command, args).status === 0);
  assert.ok(opened, 'no ordinary tool could open the zip');
  for (const { name, data } of files) assert.ok(data.equals(fs.readFileSync(path.join(dir, 'out', name))), name);
  fs.rmSync(dir, { recursive: true, force: true });
});
