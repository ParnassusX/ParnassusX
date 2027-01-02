const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18N = require('../lib/i18n.js');
require('../locales/it.js');
const WLM = require('../lib/layout.js');
const { allKeys } = require('../tools/list-strings.js');

const root = path.join(__dirname, '..');
const italian = I18N.dictionaries.it;
const placeholders = text => (text.match(/\{\w+\}/g) || []).sort().join(',');

test('every string in the code and the pages has an Italian translation', () => {
  const missing = allKeys().filter(key => !(key in italian));
  assert.deepEqual(missing, [], 'add these to locales/it.js');
});

test('the Italian dictionary has no entries the code no longer uses', () => {
  const used = new Set(allKeys());
  assert.deepEqual(Object.keys(italian).filter(key => !used.has(key)), []);
});

test('a translation keeps the same placeholders as the English text', () => {
  for (const [english, translated] of Object.entries(italian)) {
    assert.equal(placeholders(translated), placeholders(english), `placeholders differ for: ${english}`);
    assert.ok(translated.trim().length > 0, `empty translation for: ${english}`);
  }
});

test('t() formats placeholders, falls back to English and never throws on a missing one', () => {
  I18N.select('en');
  assert.equal(I18N.t('Layout "{name}" saved.', { name: 'Work' }), 'Layout "Work" saved.');
  assert.equal(I18N.t('A string nobody translated {x}', { x: 1 }), 'A string nobody translated 1');
  assert.equal(I18N.t('Hello {missing}'), 'Hello {missing}');
  I18N.select('it');
  assert.equal(I18N.t('Save'), 'Salva');
  assert.equal(I18N.t('A string nobody translated'), 'A string nobody translated', 'falls back to English');
  I18N.select('en');
});

test('what is said of Chrome is said of the browser in use, never of what the user has written', () => {
  const is = (...names) => I18N.nameOf(names.map(brand => ({ brand })));
  assert.deepEqual([is('Not=A?Brand', 'Chromium', 'Microsoft Edge'), is('Brave', 'Chromium'), is('Opera GX'), is('Google Chrome'), is('toString'), I18N.nameOf(undefined)],
    ['Edge', 'Brave', 'Opera', 'Chrome', 'Chrome', 'Chrome']);
  I18N.call('Brave');
  assert.equal(I18N.t('Chrome did not reopen {windows}', { windows: 'my Chrome notes' }), 'Brave did not reopen my Chrome notes');
  I18N.call('Chrome');
});

test('counts are inflected per language', () => {
  I18N.select('it');
  assert.equal(I18N.count(1, 'window'), '1 finestra');
  assert.equal(I18N.count(3, 'window'), '3 finestre');
  assert.equal(I18N.count(2, 'tab'), '2 schede');
  I18N.select('en');
  assert.equal(I18N.count(1, 'window'), '1 window');
  assert.equal(I18N.count(3, 'window'), '3 windows');
});

test('messages produced by the layout logic follow the language', () => {
  const layout = { windows: [{ tabs: [{ url: 'https://a.test/' }] }], displays: [] };
  I18N.select('it');
  const presets = {};
  assert.equal(WLM.addPreset(presets, 'Lavoro', layout, 1).message, 'Layout "Lavoro" salvato.');
  assert.match(WLM.addPreset(presets, 'Lavoro', layout, 2).message, /esiste già/);
  assert.equal(WLM.compactSummary({ windows: [{ tabs: [{}, {}] }] }), '1 finestra · 2 schede');
  I18N.select('en');
  assert.equal(WLM.addPreset({}, 'Work', layout, 1).message, 'Layout "Work" saved.');
});

test('the language follows the browser UI language, and an unknown one falls back to English', () => {
  I18N.select('it-IT');
  assert.equal(I18N.language(), 'it');
  I18N.select('de');
  assert.equal(I18N.t('Save'), 'Save');
  I18N.select('en');
});

test('every message key the manifest uses exists in both locales', () => {
  const manifest = fs.readFileSync(path.join(root, 'manifest.json'), 'utf8');
  const keys = [...manifest.matchAll(/__MSG_(\w+)__/g)].map(m => m[1]);
  assert.ok(keys.length >= 4);
  for (const locale of ['en', 'it']) {
    const messages = JSON.parse(fs.readFileSync(path.join(root, '_locales', locale, 'messages.json'), 'utf8'));
    for (const key of keys) assert.ok(messages[key] && messages[key].message, `${locale} lacks ${key}`);
  }
  assert.equal(JSON.parse(manifest).default_locale, 'en');
});

test('every {placeholder} in a message is given a value under the same name', () => {
  const files = ['popup.js', 'sidepanel.js', 'sidepanel-screens.js', 'welcome.js', 'background.js', ...['background', 'lib'].flatMap(dir => fs.readdirSync(path.join(root, dir)).map(name => `${dir}/${name}`))];
  let checked = 0;
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const match of text.matchAll(/\bt\((['"])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
      const needed = [...match[2].matchAll(/\{(\w+)\}/g)].map(m => m[1]).filter(name => name !== 'brand');
      if (!needed.length) continue;
      // The values: from the comma after the text to the bracket that closes the call.
      let depth = 1;
      let end = match.index + match[0].length;
      while (depth && end < text.length) { if ('([{'.includes(text[end])) depth++; else if (')]}'.includes(text[end])) depth--; end++; }
      const values = text.slice(match.index + match[0].length, end);
      for (const name of needed) assert.match(values, new RegExp(`[{,]\\s*(?:\\.\\.\\.|${name}\\s*[:,}])`), `${file}: {${name}} gets no value in t('${match[2]}'`);
      checked++;
    }
  }
  assert.ok(checked > 40, `only ${checked} messages found: the search itself is broken`);
});
