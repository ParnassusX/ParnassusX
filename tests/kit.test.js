const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { listing, guide, PICTURES } = require('../tools/store-kit.js');
const { shippedManifest } = require('../tools/package.js');

const texts = listing();
const html = guide(texts, 'sash-1.2.3.zip');

test('every text the store asks for is there, and none has a blank to fill in', () => {
  for (const [name, text] of Object.entries({ ...texts, permissions: '-' })) {
    assert.ok(text.length > 0, `${name} is empty`);
    assert.doesNotMatch(text, /\[[A-Z]|\*\*|undefined/, `${name} is not ready to paste`);
  }
  assert.match(texts.privacy, /^https:\/\/[^/]+\/privacy\.html$/);
});

test('the package asks only for permissions that have a reason to paste', () => {
  const { permissions, optional_permissions, optional_host_permissions = [] } = shippedManifest();
  assert.deepEqual(texts.permissions.map(p => p.name), [...permissions, ...optional_permissions, ...optional_host_permissions]);
  for (const { name, why } of texts.permissions) assert.ok(why && why.length > 30 && why.length <= 1000, `${name}: ${why}`);
});

test('the texts fit in their fields', () => {
  assert.ok(texts.test.length <= 500, `test instructions: ${texts.test.length} characters of 500`);
  assert.ok(texts.purpose.length <= 1000);
  for (const text of [texts.english, texts.italian]) assert.ok(text.length > 1000 && text.length <= 16000);
});

test('the listing says what is remembered and that it asks first, as the store wants', () => {
  assert.match(texts.english, /WHAT IT REMEMBERS[\s\S]*position and size[\s\S]*addresses and titles[\s\S]*asks before it starts/);
  assert.match(texts.italian, /COSA RICORDA[\s\S]*Posizione e dimensioni[\s\S]*Indirizzi e titoli[\s\S]*Lo chiede prima di cominciare/);
});

test('the guide has every text and picture, and works without a network', () => {
  const pasted = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map(m => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  for (const text of [texts.english, texts.italian, texts.purpose, texts.test, texts.privacy, ...texts.permissions.map(p => p.why)]) assert.ok(pasted.includes(text), `not in the guide: ${text.slice(0, 60)}`);
  for (const [from, name] of PICTURES) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', from)), from);
    assert.ok(html.includes(`src="${name}"`), `the guide does not show ${name}`);
  }
  assert.doesNotMatch(html, /(?:src|<link[^>]*href)="https?:/, 'nothing is loaded from elsewhere');
  assert.doesNotMatch(html, /undefined|\$\{|\[object/);
});
