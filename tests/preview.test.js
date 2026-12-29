const test = require('node:test');
const assert = require('node:assert/strict');
const PREVIEW = require('../lib/preview.js');

test('preview is an SVG with one rect per window and one per screen', () => {
  const svg = PREVIEW.renderPreviewSvg({
    displays: [{ id: '1', isPrimary: true, workArea: { left: 0, top: 0, width: 1920, height: 1040 } }],
    windows: [
      { left: 0, top: 0, width: 960, height: 1040, tabs: [{ url: 'https://a.test/' }] },
      { left: 960, top: 0, width: 960, height: 1040, tabs: [{ url: 'https://b.test/' }] },
    ],
  });
  assert.match(svg, /^<svg /);
  assert.equal((svg.match(/class="win/g) || []).length, 2);
  assert.equal((svg.match(/class="screen"/g) || []).length, 1);
});

test('the preview label counts windows with the right plural', () => {
  const one = PREVIEW.renderPreviewSvg({ displays: [], windows: [{ left: 0, top: 0, width: 10, height: 10, tabs: [] }] });
  assert.match(one, /aria-label="Layout preview: 1 window"/);
  const two = PREVIEW.renderPreviewSvg({ displays: [], windows: [{ left: 0, top: 0, width: 10, height: 10, tabs: [] }, { left: 20, top: 0, width: 10, height: 10, tabs: [] }] });
  assert.match(two, /aria-label="Layout preview: 2 windows"/);
});

test('preview ignores windows without geometry and never injects markup', () => {
  const svg = PREVIEW.renderPreviewSvg({
    displays: [],
    windows: [{ tabs: [{ url: 'https://a.test/' }] }, { left: 0, top: 0, width: 10, height: 10, tabs: [], focused: true }],
  });
  assert.equal((svg.match(/class="win/g) || []).length, 1);
  assert.equal(svg.includes('<script'), false);
});

test('a window has the sign of what its page is for, as the page in view says', () => {
  global.WLM = require('../lib/layout.js');
  const draw = tabs => PREVIEW.renderPreviewSvg({ displays: [], windows: [{ left: 0, top: 0, width: 960, height: 800, tabs }, { left: 960, top: 0, width: 960, height: 800, tabs }] });
  const mail = draw([{ url: 'https://mail.google.com/' }]);
  assert.equal((mail.match(/win-sign/g) || []).length, 2);
  assert.ok(mail.includes(PREVIEW.SIGNS.mail[1]));
  assert.equal(draw([{ url: 'https://outlook.live.com/mail/' }]), mail, 'another site for the same thing looks the same');
  assert.ok(draw([{ url: 'https://mail.google.com/' }, { url: 'https://web.whatsapp.com/', active: true }]).includes(PREVIEW.SIGNS.chat[1]));
  assert.deepEqual(Object.keys(PREVIEW.SIGNS).sort(), [...require('../lib/sites.js').kinds].sort(), 'every kind has a sign');
});

test('a site that is not known has a colour of its own and its initial', () => {
  global.WLM = require('../lib/layout.js');
  const svg = PREVIEW.renderPreviewSvg({
    displays: [{ id: '1', isPrimary: true, workArea: { left: 0, top: 0, width: 1920, height: 1040 } }],
    windows: [
      { left: 0, top: 0, width: 960, height: 1040, tabs: [{ url: 'https://acme.test/x' }] },
      { left: 960, top: 0, width: 960, height: 1040, tabs: [{ url: 'https://intranet.example/d' }] },
    ],
  });
  assert.match(svg, />A<\/text>/);
  assert.equal((svg.match(/win-letter/g) || []).length, 2);
  assert.equal(PREVIEW.hueFor('Github'), PREVIEW.hueFor('Github'), 'stable per site');
});

test('a site name is escaped before it reaches the markup', () => {
  global.WLM = { windowSite: () => '<script>alert(1)</script>' };
  const svg = PREVIEW.renderPreviewSvg({
    displays: [],
    windows: [{ left: 0, top: 0, width: 400, height: 300, tabs: [{ url: 'https://x.test/' }] }],
  });
  assert.equal(svg.includes('<script'), false);
  global.WLM = require('../lib/layout.js');
});
