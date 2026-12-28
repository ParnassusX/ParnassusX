const test = require('node:test');
const assert = require('node:assert/strict');
const WLM = require('../lib/layout.js');
const ARRANGE = require('../lib/arrange.js');
const PREVIEW = require('../lib/preview.js');

// A backup can come from anyone. Thousands of broken and malicious ones, always
// the same for the same seed, so that a failure can be repeated.
function random(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const NASTY = [null, undefined, true, 0, -0, -1, 1e308, -1e308, NaN, Infinity, '', ' ', '__proto__', 'constructor', '<img src=x onerror=alert(1)>', '"><script>alert(1)</script>', 'javascript:alert(1)',
  'data:text/html,<script>1</script>', 'file:///etc/passwd', 'chrome://settings', 'https://ok.test/', 'http://ok.test/a?b=1#c', 'https:ok.test', '\u202Ehttps://x.test', 'x'.repeat(5000), [], {}, [[]], () => 1];
const KEYS = ['windows', 'displays', 'tabs', 'url', 'title', 'left', 'top', 'width', 'height', 'state', 'focused', 'displayId', 'active', 'pinned', 'split', 'bounds', 'workArea', 'id', 'isPrimary', '__proto__', 'constructor', 'toString'];

function garbage(next, depth = 0) {
  const pick = list => list[Math.floor(next() * list.length)];
  if (depth > 5 || next() < 0.35) return pick(NASTY);
  if (next() < 0.5) return Array.from({ length: Math.floor(next() * 4) }, () => garbage(next, depth + 1));
  const object = {};
  for (let i = Math.floor(next() * 6); i >= 0; i--) Object.defineProperty(object, pick(KEYS), { value: garbage(next, depth + 1), enumerable: true, configurable: true, writable: true });
  return object;
}
// Close enough to a real layout for its pieces to get through.
function almostLayout(next) {
  const some = make => Array.from({ length: 1 + Math.floor(next() * 3) }, make);
  const value = () => (next() < 0.5 ? Math.round(next() * 6000 - 2000) : garbage(next, 4));
  const rect = () => ({ left: value(), top: value(), width: value(), height: value() });
  return {
    windows: some(() => ({ ...rect(), state: garbage(next, 4), displayId: garbage(next, 4), tabs: some(() => (next() < 0.7 ? { url: next() < 0.6 ? `https://s${Math.floor(next() * 9)}.test/${Math.floor(next() * 9)}` : garbage(next, 4), title: garbage(next, 4), split: Math.floor(next() * 3) } : garbage(next, 4))) })),
    displays: some(() => ({ id: garbage(next, 4), isPrimary: next() < 0.5, bounds: rect(), workArea: rect() })),
  };
}

const SCREENS = [{ id: '1', isPrimary: true, bounds: { left: 0, top: 0, width: 1920, height: 1080 }, workArea: { left: 0, top: 0, width: 1920, height: 1040 } }];

test('no imported file can crash it, reach a dangerous address or put a window out of reach', () => {
  const next = random(20261228);
  let kept = 0;
  for (let i = 0; i < 4000; i++) {
    const file = next() < 0.3 ? garbage(next) : { [NASTY[Math.floor(next() * NASTY.length)]]: almostLayout(next), [`Layout ${i}`]: almostLayout(next) };
    const presets = {};
    WLM.mergeImport(presets, file, 1);
    assert.equal(Object.getPrototypeOf(presets), Object.prototype);
    for (const [name, entry] of Object.entries(presets)) {
      kept++;
      assert.ok(name.length <= 100 && !['__proto__', 'constructor', 'prototype'].includes(name));
      for (const win of entry.windows) {
        for (const side of ['left', 'top', 'width', 'height']) assert.ok(win[side] === undefined || Number.isFinite(win[side]), `${name}: ${side} is ${win[side]}`);
        for (const tab of win.tabs) assert.match(new URL(tab.url).protocol, /^https?:$/);
        const at = WLM.planPlacement(win, SCREENS, entry.displays, { fit: true });
        for (const side of ['left', 'top', 'width', 'height']) assert.ok(Number.isFinite(at[side]), `run ${i}: ${side} is ${at[side]} for ${JSON.stringify(win).slice(0, 200)}`);
        assert.ok(at.left + at.width > 0 && at.left < 1920 && at.top >= 0 && at.top < 1040, `run ${i}: out of reach ${JSON.stringify(at)}`);
      }
      const svg = PREVIEW.renderPreviewSvg(entry);
      assert.doesNotMatch(svg, /<script|<img|onerror|NaN|Infinity|undefined/, `run ${i}`);
      ARRANGE.plan(entry.windows, [{ id: 1, left: 0, top: 0, width: 800, height: 600, tabs: [{ id: 1, url: 'https://s1.test/1' }] }]);
    }
  }
  assert.ok(kept > 1500, `only ${kept} layouts got through: the test is not testing much`);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(Object.keys(Object.prototype), []);
});
