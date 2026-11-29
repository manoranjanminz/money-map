// Run with: node --test tests/liquid.test.js  (from the repository root)
const test = require('node:test'), assert = require('node:assert');
const LIQ = require('../src/liquid.js');

test('blendedSavingsRate computes progressive Indian bank slabs accurately', () => {
  const slabs = [[100000, 3.0], [500000, 5.0], [1000000, 7.0], [Infinity, 7.25]];
  assert.strictEqual(LIQ.blendedSavingsRate(slabs, 100000), 3.0);
  // ₹5L: ₹1L @ 3% (3,000) + ₹4L @ 5% (20,000) = 23,000 / 5,00,000 = 4.6%
  assert.strictEqual(LIQ.blendedSavingsRate(slabs, 500000), 4.6);
  // ₹10L: 23,000 + ₹5L @ 7% (35,000) = 58,000 / 10,00,000 = 5.8%
  assert.strictEqual(LIQ.blendedSavingsRate(slabs, 1000000), 5.8);
  assert.strictEqual(LIQ.blendedSavingsRate(slabs, 0), 0);
});

test('instant horizon filters out non-instant instruments and flags DICGC & ₹50k cap', () => {
  const r = LIQ.evaluate({amount: 700000, horizon: 'instant', taxSlab: 0.30, riskMax: 'arbitrage'});
  const ids = r.ranked.map(x => x.id);
  assert.ok(ids.includes('autosweep-fd'));
  assert.ok(ids.includes('mf-liquid'));
  assert.ok(!ids.includes('tbill-91'));
  assert.ok(!ids.includes('mf-arbitrage'));
  assert.ok(r.ranked.some(x => x.dicgcWarn));
  assert.ok(r.tips.some(t => t.includes('50,000')));
  assert.ok(r.tips.some(t => t.includes('DICGC')));
});

test('30% bracket over 3–12+ months makes Arbitrage beat Liquid/FD post-tax', () => {
  const liveFunds = [
    {isin: 'INF001', name: 'Test Liquid Direct Growth', cat: 'liquid', nav: 100, date: '2026-11-27', r3m: 7.1, r6m: 7.1, r1y: 7.1},
    {isin: 'INF002', name: 'Test Arbitrage Direct Growth', cat: 'arbitrage', nav: 100, date: '2026-11-27', r3m: 7.2, r6m: 7.3, r1y: 7.4},
  ];
  const rMed = LIQ.evaluate({amount: 500000, horizon: 'medium', taxSlab: 0.30, riskMax: 'arbitrage', liveFunds, liveAsOf: '2026-11-27'});
  const arb = rMed.ranked.find(x => x.cat === 'arbitrage');
  const liq = rMed.ranked.find(x => x.cat === 'liquid');
  assert.ok(arb && liq);
  assert.strictEqual(arb.live, true);
  assert.ok(arb.netRate > liq.netRate, `expected arbitrage net (${arb.netRate}) > liquid net (${liq.netRate})`);
  assert.strictEqual(rMed.best.id, arb.id);

  // 12+ months with LTCG exemption beats even more strongly
  const rYr = LIQ.evaluate({amount: 500000, horizon: 'yearplus', taxSlab: 0.30, riskMax: 'arbitrage', liveFunds, ltcgExempt: true});
  const arbYr = rYr.ranked.find(x => x.cat === 'arbitrage');
  assert.strictEqual(arbYr.taxYear, 0);
  assert.strictEqual(arbYr.netRate, 7.4);
});

test('old regime 80TTA lowers tax on savings accounts compared to new regime', () => {
  const newReg = LIQ.evaluate({amount: 200000, horizon: 'yearplus', taxSlab: 0.30, regime: 'new', riskMax: 'bank'});
  const oldReg = LIQ.evaluate({amount: 200000, horizon: 'yearplus', taxSlab: 0.30, regime: 'old', riskMax: 'bank'});
  const savNew = newReg.ranked.find(x => x.id === 'equitas-savings');
  const savOld = oldReg.ranked.find(x => x.id === 'equitas-savings');
  assert.ok(savOld.taxYear < savNew.taxYear);
  assert.ok(savOld.netRate > savNew.netRate);
});

test('riskMax=bank excludes mutual funds and supports custom user bank rates', () => {
  const custom = [{
    id: 'my-bank', name: 'My Custom Bank FD', kind: 'fd', risk: 'bank',
    liquidity: 'instant', minDays: 0, rate: 8.1, verified: 'custom',
  }];
  const r = LIQ.evaluate({amount: 300000, horizon: 'short', taxSlab: 0.10, riskMax: 'bank', custom});
  assert.ok(r.ranked.every(x => x.risk === 'bank'));
  assert.strictEqual(r.best.id, 'my-bank');
});
