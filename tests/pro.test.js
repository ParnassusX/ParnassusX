const test = require('node:test');
const assert = require('node:assert/strict');
const PRO = require('../lib/pro.js');
const CONFIG = require('../lib/config.js');

const config = { ...CONFIG, checkoutUrl: 'https://shop.test/p', productId: 'abc==', trialDays: 14, maxActivations: 10 };
const DAY = PRO.DAY_MS;

test('with nothing for sale every feature is open and no price can appear', () => {
  assert.deepEqual(PRO.status({ config: { ...config, productId: '' }, now: 0 }), { tier: 'early', automatic: true });
  assert.equal(PRO.forSale({ ...config, checkoutUrl: '' }), false);
});

test('the trial starts at the first put-back and ends after the days promised', () => {
  assert.deepEqual(PRO.status({ config, now: 999 * DAY }), { tier: 'trial', automatic: true, started: false, daysLeft: 14 });
  const at = now => PRO.status({ config, trialStartedAt: 100 * DAY, now });
  assert.equal(at(100 * DAY).daysLeft, 14);
  assert.equal(at(113.5 * DAY).daysLeft, 1);
  assert.deepEqual(at(114 * DAY), { tier: 'free', automatic: false });
  assert.equal(at(50 * DAY).daysLeft, 14, 'a clock set back does not add days');
});

test('whoever had it before there was a price keeps everything, without a trial', () => {
  assert.deepEqual(PRO.status({ config, early: true, now: 0 }), { tier: 'gift', automatic: true });
  assert.deepEqual(PRO.status({ config, early: true, trialStartedAt: 1, now: 9999 * DAY }), { tier: 'gift', automatic: true });
  assert.equal(PRO.status({ config, early: true, license: { key: 'K' }, now: 0 }).tier, 'pro', 'one who buys anyway is a customer');
  assert.equal(PRO.status({ config: { ...config, checkoutUrl: '' }, early: true, now: 0 }).tier, 'early');
});

test('a key makes it Pro for good, whatever the trial says', () => {
  assert.deepEqual(PRO.status({ config, license: { key: 'K' }, trialStartedAt: 1, now: 9999 * DAY }), { tier: 'pro', automatic: true });
});

test('a pasted key is cleaned, and junk is refused before any request', () => {
  assert.equal(PRO.normalizeKey('  85db562a-c11d4b06\n-a2335a6b-8c079166 '), '85DB562A-C11D4B06-A2335A6B-8C079166');
  for (const bad of ['', null, 'short', 'has spaces and; symbols!', 'x'.repeat(200)]) assert.equal(PRO.normalizeKey(bad), null);
});

test('the request sends the product and the key, nothing about the user', () => {
  const { url, body } = PRO.verifyRequest(config, 'KEY-1');
  assert.equal(url, 'https://api.gumroad.com/v2/licenses/verify');
  assert.deepEqual([...new URLSearchParams(body).keys()], ['product_id', 'license_key', 'increment_uses_count']);
  assert.equal(new URLSearchParams(body).get('product_id'), 'abc==');
});

test('answers from Gumroad: valid, unknown, refunded, used too often, unreadable', () => {
  const read = body => PRO.readVerification(body, config);
  assert.equal(read({ success: true, uses: 1, purchase: { refunded: false, disputed: false } }).ok, true);
  assert.match(read({ success: false, message: 'That license does not exist for the provided product.' }).message, /not recognised/);
  assert.match(read({ success: true, uses: 2, purchase: { refunded: true } }).message, /refunded/);
  assert.equal(read({ success: true, uses: 2, purchase: { disputed: true } }).ok, false);
  assert.match(read({ success: true, uses: 11, purchase: {} }).message, /11 times/);
  assert.equal(read({ success: true, uses: 10, purchase: {} }).ok, true, 'the limit itself is allowed');
  assert.equal(read(null).ok, false);
});
