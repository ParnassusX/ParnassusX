const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { render } = require('../tools/build-site.js');
const CONFIG = require('../lib/config.js');

const site = path.join(__dirname, '..', 'site');
const early = render({ ...CONFIG, checkoutUrl: '', productId: '', storeUrl: '', siteUrl: '', sellerName: '', contactEmail: '' });
const SALE = { ...CONFIG, checkoutUrl: 'https://seller.gumroad.com/l/pro', productId: 'p==', storeUrl: 'https://chromewebstore.google.com/detail/x', siteUrl: 'https://example.com/', sellerName: 'Ada Rossi', contactEmail: 'help@example.com' };
const sale = render(SALE);
const each = check => [['early access', early], ['for sale', sale]].forEach(([kind, files]) => Object.entries(files).forEach(([name, html]) => check(html, `${kind}: ${name}`, name, files)));

test('the committed site is the one the current configuration produces', () => {
  for (const [name, html] of Object.entries(render())) {
    const committed = fs.readFileSync(path.join(site, name), 'utf8').replace(/\r\n/g, '\n'); // Windows checkouts
    assert.equal(committed, html, `${name} is out of date: run npm run site`);
  }
});

test('the terms of sale exist only when something is for sale', () => {
  assert.deepEqual(Object.keys(early).sort(), ['index.html', 'it/index.html', 'it/privacy.html', 'privacy.html']);
  assert.deepEqual(Object.keys(sale).sort(), ['index.html', 'it/index.html', 'it/privacy.html', 'it/terms.html', 'privacy.html', 'terms.html']);
});

test('every local link, image and anchor resolves', () => {
  each((html, label, name, files) => {
    for (const [, target] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|mailto:)/.test(target)) continue;
      const [file, anchor] = target.split('#');
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(name), file || path.posix.basename(name)));
      assert.ok(resolved in files || (!/\.html$/.test(resolved) && fs.existsSync(path.join(site, resolved))), `${label} links to a missing file: ${target}`);
      if (anchor) assert.ok(files[resolved].includes(`id="${anchor}"`), `${label}: nothing is called #${anchor}`);
    }
  });
});

test('the pages load nothing from elsewhere, run no scripts and describe themselves', () => {
  const links = new Set([SALE.checkoutUrl, SALE.storeUrl]);
  each((html, label) => {
    assert.equal(/<script|<iframe|@import/i.test(html), false, `${label} runs or embeds something`);
    for (const [tag, , address] of html.matchAll(/<\w+[^>]*\b(src|href)="(https?:[^"]+)"[^>]*>/g)) {
      const harmless = /^<link rel="(canonical|alternate)"/.test(tag) || (/^<a /.test(tag) && links.has(address));
      assert.ok(harmless, `${label} reaches out: ${tag}`);
    }
    assert.match(html, /<html lang="(en|it)">/, label);
    assert.match(html, /<title>[^<]{10,}<\/title>/, label);
    assert.match(html, /<meta name="description" content="[^"]{40,}"/, label);
    assert.doesNotMatch(html, /undefined|\$\{|\[object/, label);
    for (const [img] of html.matchAll(/<img\b[^>]*>/g)) assert.match(img, /\balt="/, `${label}: ${img}`);
  });
});

test('in early access no page shows a price or a way to pay, and early users are told they keep it', () => {
  for (const [name, html] of Object.entries(early)) {
    assert.equal(html.includes(CONFIG.priceLabel), false, name);
    assert.doesNotMatch(html, /gumroad|terms\.html/i, name);
  }
  assert.match(early['index.html'], /it stays free for whoever installs it now/);
  assert.match(early['it/index.html'], /resta gratis per chi la installa adesso/);
});

test('when it is for sale the buyer finds the price, the seller, the refund and who is not selling', () => {
  for (const folder of ['', 'it/']) {
    const home = sale[`${folder}index.html`];
    assert.ok(home.includes(SALE.priceLabel) && home.includes(`href="${SALE.checkoutUrl}"`) && home.includes(`href="${SALE.storeUrl}"`));
    const terms = sale[`${folder}terms.html`];
    for (const needed of [SALE.sellerName, SALE.contactEmail, SALE.priceLabel, `${SALE.refundDays}`, 'Google', 'Gumroad']) assert.ok(terms.includes(needed), `${folder}terms.html does not mention ${needed}`);
    assert.ok(home.includes('terms.html'), 'the terms are linked from the home page');
  }
});

test('the privacy policy names what is stored, where, and the only request, when there is one', () => {
  for (const { 'privacy.html': english, 'it/privacy.html': italian } of [early, sale]) {
    assert.match(english, /does not send your windows, tabs, layouts or habits to anyone/);
    assert.match(english, /fingerprints/);
    assert.match(english, /a note that/);
    assert.match(english, /Limited Use/);
    assert.match(italian, /Non invia alcun dato/);
  }
  assert.match(early['privacy.html'], /does not contact any server/);
  assert.match(sale['privacy.html'], /sent to Gumroad to check that the key is valid/);
  assert.doesNotMatch(sale['privacy.html'], /does not contact any server/);
});

test('the store images exist at the sizes the Chrome Web Store asks for', () => {
  const size = file => { const b = fs.readFileSync(file); let i = 2; while (i < b.length) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); } return null; };
  for (const lang of ['en', 'it']) {
    const dir = path.join(__dirname, '..', 'store', lang);
    for (let n = 1; n <= 5; n++) assert.deepEqual(size(path.join(dir, `screenshot-${n}.jpg`)), [1280, 800], `${lang} screenshot ${n}`);
    assert.deepEqual(size(path.join(dir, 'promo-small.jpg')), [440, 280]);
    assert.deepEqual(size(path.join(dir, 'promo-marquee.jpg')), [1400, 560]);
  }
});
