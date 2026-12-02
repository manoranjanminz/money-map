// Run with: node --test tests/vault.test.js  (from the repository root)
const test = require('node:test'), assert = require('node:assert');
const V = require('../src/vault.js');
const fast = {iter: 1000};   // keep tests quick; the app uses V.ITER

test('Locked backup round-trips and hides the content', async () => {
  const text = JSON.stringify({txns: [{date: '2026-10-01', desc: 'UPI-SWIGGY', amount: -456}], note: 'ಕನ್ನಡ ₹ test'});
  const locked = await V.lock(text, 'correct horse battery', fast);
  assert.ok(!locked.includes('SWIGGY'));
  const obj = JSON.parse(locked);
  assert.ok(V.isLocked(obj));
  assert.strictEqual(obj.format, V.FORMAT);
  assert.strictEqual(await V.unlock(obj, 'correct horse battery'), text);
});

test('Wrong passphrase or tampered file is refused', async () => {
  const obj = JSON.parse(await V.lock('{"txns":[]}', 'right', fast));
  await assert.rejects(V.unlock(obj, 'wrong'), e => e.code === 'wrong');
  const bad = {...obj, data: obj.data.slice(0, -4) + 'AAAA'};
  await assert.rejects(V.unlock(bad, 'right'), e => e.code === 'wrong');
});

test('Each lock uses fresh salt and IV', async () => {
  const a = JSON.parse(await V.lock('same', 'p', fast)), b = JSON.parse(await V.lock('same', 'p', fast));
  assert.notStrictEqual(a.salt, b.salt);
  assert.notStrictEqual(a.iv, b.iv);
  assert.notStrictEqual(a.data, b.data);
});

test('Plain backups are not mistaken for locked ones', () => {
  assert.strictEqual(V.isLocked({txns: []}), false);
  assert.strictEqual(V.isLocked(null), false);
  assert.ok(V.ITER >= 600000);
});
