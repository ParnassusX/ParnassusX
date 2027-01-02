// Builds the zip to upload to the Chrome Web Store: only the files the extension
// needs, no tests, no documents.    npm run package
// Writes dist/<name>-<version>.zip and dist/extension/ (the same files, to load
// unpacked). dist/ is not committed. Refuses to package something half set up.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.resolve(__dirname, '..');
const CONFIG = require('../lib/config.js');
const PRO = require('../lib/pro.js');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

// Everything that ships. tests/package.test.js checks that every file the
// manifest, the pages and the scripts mention is in here.
const SHIPPED = [
  'manifest.json', 'background.js', 'background', 'lib', 'locales', '_locales', 'library', 'style.css', 'LICENSE',
  'popup.html', 'popup.js', 'sidepanel.html', 'sidepanel.js', 'sidepanel-screens.js', 'sidepanel-library.js', 'welcome.html', 'welcome.js', 'open.html', 'open.js',
  'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png', 'icons/demo.svg',
];

function filesOf(entry) {
  const full = path.join(root, entry);
  if (!fs.statSync(full).isDirectory()) return [entry];
  return fs.readdirSync(full).sort().flatMap(name => filesOf(`${entry}/${name}`));
}
// The dialog that explains how to install Sash Programs ships when there is something to
// download, or in the trial (tools/trial-build.js).
const PROGRAMS = 'sidepanel-programs.js';
const shippedFiles = (config = CONFIG) => [...SHIPPED, ...(config.programsUrl ? [PROGRAMS] : [])].flatMap(filesOf);

// On Windows, Git writes text files with other line endings. The package has to be
// the same wherever it is built: what is uploaded is what was tested.
function contents(name, config = CONFIG) {
  const data = fs.readFileSync(path.join(root, name));
  if (name.endsWith('.png')) return data;
  const text = data.toString('utf8').replace(/\r\n/g, '\n');
  return Buffer.from(name === 'sidepanel.html' && !config.programsUrl ? text.replace(/^.*sidepanel-programs\.js.*\n/m, '') : text);
}

// Problems that would embarrass the seller after the upload.
function problems(config = CONFIG) {
  const found = [];
  const started = [config.checkoutUrl, config.productId].filter(Boolean).length;
  if (started === 1) found.push('lib/config.js has only one of checkoutUrl and productId: nothing would be for sale. Fill in both, or neither.');
  if (PRO.forSale(config)) {
    if (!/^https:\/\//.test(config.checkoutUrl)) found.push('checkoutUrl must start with https://');
    for (const field of ['sellerName', 'contactEmail']) if (!config[field]) found.push(`${field} is empty: buyers must know who sells and how to reach them.`);
  }
  for (const lang of ['en', 'it']) {
    const { appName, appDescription } = JSON.parse(fs.readFileSync(path.join(root, '_locales', lang, 'messages.json'), 'utf8'));
    if (!appName.message.startsWith(config.brand)) found.push(`_locales/${lang}: appName does not start with "${config.brand}", the brand in lib/config.js`);
    if (appName.message.length > 75) found.push(`_locales/${lang}: appName is longer than the 75 characters the store allows`);
    if (appDescription.message.length > 132) found.push(`_locales/${lang}: appDescription is longer than the 132 characters the store allows`);
  }
  return found;
}

// The manifest that ships: with the website, so Chrome can link to it. Until
// there is something to buy, without access to Gumroad, and with a policy by
// which Chrome itself stops the extension from contacting any server. Until Sash
// Programs can be downloaded, without the permission to talk to it.
function shippedManifest(config = CONFIG) {
  const { optional_permissions, optional_host_permissions, content_security_policy: { extension_pages: policy }, ...rest } = manifest;
  const sale = PRO.forSale(config);
  return {
    ...rest,
    optional_permissions: optional_permissions.filter(name => name !== 'nativeMessaging' || config.programsUrl),
    ...(sale ? { optional_host_permissions } : {}),
    content_security_policy: { extension_pages: sale ? policy : policy.replace(/ https:[^; ]+/g, '') },
    ...(config.siteUrl ? { homepage_url: config.siteUrl } : {}),
  };
}

// ---- A minimal zip writer, so packaging needs nothing installed -----------

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function zip(files) {
  const DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // fixed, so the same files give the same zip
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const title = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(0x0800, 2); // UTF-8 names
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(DOS_DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(title.length, 22);
    local.push(Buffer.from('PK\x03\x04', 'latin1'), common, title, packed);
    const entry = Buffer.alloc(14);
    entry.writeUInt32LE(offset, 10);
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, entry, title);
    offset += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

function build() {
  const found = problems();
  if (found.length) {
    console.error('Not packaged:\n' + found.map(p => `  - ${p}`).join('\n'));
    process.exit(1);
  }
  const files = shippedFiles().map(name => ({ name, data: contents(name) }));
  files.find(file => file.name === 'manifest.json').data = Buffer.from(JSON.stringify(shippedManifest(), null, 2) + '\n');
  const dist = path.join(root, 'dist');
  // An old package could be uploaded by mistake. The trial stays: Chrome may be using it.
  fs.mkdirSync(dist, { recursive: true });
  for (const name of fs.readdirSync(dist)) if (name !== 'prova') fs.rmSync(path.join(dist, name), { recursive: true, force: true });
  for (const { name, data } of files) {
    const target = path.join(dist, 'extension', name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  const archive = zip(files);
  const file = path.join(dist, `${CONFIG.brand.toLowerCase().replace(/\W+/g, '-')}-${manifest.version}.zip`);
  fs.writeFileSync(file, archive);
  console.log(`${path.relative(root, file)}: ${files.length} files, ${(archive.length / 1024).toFixed(0)} KB`);
  console.log(PRO.forSale(CONFIG)
    ? `For sale: ${CONFIG.priceLabel} at ${CONFIG.checkoutUrl}, after ${CONFIG.trialDays} days of trial.`
    : 'Early access: everything is unlocked and nothing is for sale (checkoutUrl and productId in lib/config.js are empty).');
  return file;
}

if (require.main === module) build();
module.exports = { shippedFiles, shippedManifest, contents, problems, zip, build };
