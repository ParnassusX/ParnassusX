const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SITES = require('../lib/sites.js');

test('every site has a web address and a name that can be written', () => {
  const seen = new Set();
  for (const { url, names, kind } of SITES.sites) {
    assert.equal(new URL(url).protocol, 'https:', url);
    assert.ok(!seen.has(url), `${url} is there twice`);
    seen.add(url);
    assert.doesNotThrow(() => new RegExp(names), url);
    assert.equal(names, names.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), `${names}: lower case, no accents`);
    assert.equal(SITES.kindOf(url), kind, url);
  }
});

test('a page is told by its site, its folder or what it belongs to', () => {
  const cases = {
    'https://mail.google.com/mail/u/1/#inbox/abc': 'mail', 'https://docs.google.com/spreadsheets/d/1/edit': 'sheets', 'https://docs.google.com/document/d/1/edit': 'docs',
    'https://acme.atlassian.net/browse/X-1': 'tasks', 'https://acme.slack.com/archives/C1': 'chat', 'https://webmail.acme.it/': 'mail', 'https://mail.libero.it/appsuite/': 'mail', 'https://gitlab.acme.it/x': 'code', 'https://app.slack.com/client/T1': 'chat', 'https://outlook.office.com/calendar/view/week': 'calendar',
    'https://www.google.com/search?q=chrome': null, 'https://www.google.com/maps/@45,9': 'maps', 'http://localhost:3000/': 'code', 'https://constructor.example.com/': null, 'about:blank': null, 'not an address': null,
  };
  for (const [url, kind] of Object.entries(cases)) assert.equal(SITES.kindOf(url), kind, url);
});

test('nearly every place of the ready-made layouts is for a known kind of page', () => {
  const { templates } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library', 'templates.json'), 'utf8'));
  const without = templates.flatMap(({ id, windows }) => windows.filter(({ pages }) => !pages.some(({ url }) => SITES.kindOf(url))).map(({ pages }) => `${id}: ${pages[0].url}`));
  assert.ok(without.length <= 8, `the open windows cannot be told where to go:\n${without.join('\n')}`);
});
