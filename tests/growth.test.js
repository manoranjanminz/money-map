// Run with: node --test tests/growth.test.js  (from the repository root)
// All data here is made up.
const test = require('node:test'), assert = require('node:assert');
const GRO = require('../src/growth.js');

test('price lookups', () => {
  const s = [[20260105, 100], [20260107, 110], [20260115, 130]];
  assert.strictEqual(GRO.priceOn(s, '2026-01-06'), 100);
  assert.strictEqual(GRO.priceOn(s, '2026-01-07'), 110);
  assert.strictEqual(GRO.priceOn(s, '2026-02-01'), 130);
  assert.strictEqual(GRO.priceOn(s, '2025-12-01'), 100);     // before the first price: the first one
  assert.strictEqual(GRO.priceBetween(s, '2026-01-11'), 120); // halfway between the 7th and the 15th
  assert.strictEqual(GRO.priceOn([], '2026-01-01'), null);
});

test('chart dates', () => {
  const w = GRO.datesFor('1w', '2026-11-29', '2020-01-01');
  assert.strictEqual(w.length, 8); assert.strictEqual(w[0], '2026-11-22'); assert.strictEqual(w[7], '2026-11-29');
  const all = GRO.datesFor('all', '2026-11-29', '2026-08-10');
  assert.deepStrictEqual(all, ['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-29']);
  assert.strictEqual(GRO.datesFor('1y', '2026-11-29', null).length, 53);
});

test('ratio snapping and ISIN switches', () => {
  assert.strictEqual(GRO.snapRatio(4.93), 5);
  assert.strictEqual(GRO.snapRatio(0.6), 0);
  const trades = [{isin: 'INE000Z01011', side: 'buy', qty: 2, amount: 2000, date: '2025-01-10'}];
  const H = [{src: 'cas', cls: 'in_stock', isin: 'INE000Z01029', qty: 10, invested: 2000, value: 2500}];
  const pin = {INE000Z01011: [[20250110, 1000], [20250613, 1150]], INE000Z01029: [[20250616, 232], [20261127, 250]]};
  const sw = GRO.isinSwitches(trades, H, pin);
  assert.deepStrictEqual(sw, [{type: 'merger', from: 'INE000Z01011', to: 'INE000Z01029', get: 5, per: 1, record: '2025-06-16'}]);
});

test('series: replayed shares, a split into a new ISIN, a fund, and US from statements', () => {
  const src = {
    gStocks: {trades: [{isin: 'INE000Z01011', side: 'buy', qty: 2, amount: 2000, date: '2025-01-10'}]},
    gMF: {trades: [{name: 'Example Nifty 50 Index Fund Direct Growth', side: 'buy', qty: 100, amount: 1000, date: '2025-03-03'}]},
    usTrades: {trades: [{symbol: 'ABC', side: 'buy', qty: 1, amount: 100, date: '2025-02-10'}]},
    usHist: {'2025-02': {asOf: '2025-02-28', totalUsd: 110, h: [{symbol: 'ABC', qty: 1, valueUsd: 110}]},
             '2025-03': {asOf: '2025-03-31', totalUsd: 120, h: [{symbol: 'ABC', qty: 1, valueUsd: 120}]}},
  };
  const H = [
    {src: 'cas', cls: 'in_stock', isin: 'INE000Z01029', name: 'Zeta', qty: 10, invested: 2000, value: 2500},
    {src: 'cas', cls: 'mf', isin: 'INF000Z01011', name: 'Example Nifty 50 Index Fund', qty: 100, invested: 1000, value: 1300},
    {src: 'us', cls: 'us_stock', symbol: 'ABC', qty: 1, invested: 9000, value: 12000, valueUsd: 130},
  ];
  const pin = {INE000Z01011: [[20250110, 1000], [20250331, 1100], [20250613, 1150]], INE000Z01029: [[20250616, 232], [20261127, 250]], INF000Z01011: [[20250303, 10], [20250331, 11]]};
  const r = GRO.series(src, H, {in: pin, mf: pin}, ['2025-01-31', '2025-03-31', '2025-07-31', '2026-11-29']);
  const [jan, mar, jul, now] = r.points;
  // January: 2 shares at 1000, nothing else yet
  assert.deepStrictEqual(jan, {date: '2025-01-31', value: 2000, invested: 2000});
  // March: 2 × 1100 + 100 units × 11 + the US statement $120 at March's rate
  const IMP = require('../src/invimport.js'), fx = IMP.fxFor('2025-03');
  assert.strictEqual(mar.value, Math.round(2200 + 1100 + 120 * fx));
  assert.strictEqual(mar.invested, 2000 + 1000 + 9000);   // US cost as today's statement has it, from the first trade
  // July: after the 1:5 split, 10 shares of the new ISIN at 232
  const days = d => Date.parse(d + 'T00:00:00Z') / 864e5, t = (days('2025-07-31') - days('2025-03-31')) / (days('2026-11-29') - days('2025-03-31'));
  assert.ok(Math.abs(jul.value - (10 * 232 + 1100 + (120 + 10 * t) * IMP.fxFor('2025-07'))) < 1);
  // today: exactly today's holdings
  assert.deepStrictEqual(now, {date: '2026-11-29', value: 15800, invested: 12000});
  assert.deepStrictEqual(r.estimated, []);
});

test('holdings outside the order histories start when the price first reached their average cost', () => {
  const src = {gStocks: {trades: []}, cas: {asOf: '2026-10-31'}};
  const H = [{src: 'cas', cls: 'in_stock', isin: 'INE000Y01011', name: 'Ypsilon', qty: 10, invested: 1000, value: 1500}];
  const pin = {INE000Y01011: [[20250101, 80], [20250301, 101], [20260101, 150]]};
  const r = GRO.series(src, H, {in: pin}, ['2025-01-31', '2025-03-31', '2025-12-31', '2026-11-29']);
  assert.deepStrictEqual(r.estimated, ['Ypsilon']);
  assert.deepStrictEqual(r.points.map(p => p.invested), [0, 1000, 1000, 1000]);
  assert.deepStrictEqual(r.points.map(p => p.value), [0, 1010, 1010, 1500]);
});

test('gold added by hand follows the gold price from the day it was bought', () => {
  const H = [{src: 'manual', cls: 'gold', name: 'Coins', qty: 10, invested: 50000, value: 120000, bought: '2025-03-15', purity: 24}];
  const gold = [[20250101, 8000], [20250401, 9000], [20261127, 12000]];
  const r = GRO.series({}, H, {gold}, ['2025-01-31', '2025-04-30', '2026-11-29']);
  assert.deepStrictEqual(r.points.map(p => [p.value, p.invested]), [[0, 0], [90000, 50000], [120000, 50000]]);
});
