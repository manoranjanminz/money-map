// Run with: node --test tests/taxes.test.js  (from the repository root)
// All data here is made up.
const test = require('node:test'), assert = require('node:assert');
const TAX = require('../src/taxes.js');

test('SBI rate falls back to the last published day', () => {
  const rates = {'2025-12-31': 89.5, '2025-12-29': 89.0};
  assert.deepStrictEqual(TAX.ttbr(rates, '2025-12-31'), {rate: 89.5, date: '2025-12-31', sbi: true});
  assert.strictEqual(TAX.ttbr(rates, '2025-12-30').rate, 89.0);
  assert.strictEqual(TAX.ttbr(null, '2025-12-30').sbi, false);
});

test('fund kinds', () => {
  assert.strictEqual(TAX.fundKind('Example Nifty 50 Index Fund'), 'equity');
  assert.strictEqual(TAX.fundKind('Example Ultra Short Term Fund'), 'debt');
  assert.strictEqual(TAX.fundKind('Example S&P 500 Index Fund'), 'foreign');
  assert.strictEqual(TAX.fundKind('Example ELSS Tax Saver Fund'), 'equity');
});

test('capital gains: short and long term lots in one sale, a sale with no purchase, and a cost typed in', () => {
  const src = {gStocks: {trades: [
    {isin: 'INE000X01011', name: 'EXAMPLE LTD', side: 'buy', qty: 10, amount: 1000, date: '2024-01-10'},
    {isin: 'INE000X01011', name: 'EXAMPLE LTD', side: 'buy', qty: 10, amount: 1500, date: '2026-03-10'},
    {isin: 'INE000X01011', name: 'EXAMPLE LTD', side: 'sell', qty: 15, amount: 3000, date: '2026-06-01'},
  ]}, gMF: {trades: [{name: 'Example Liquid Fund Direct Growth', side: 'sell', qty: 50, amount: 5500, date: '2026-07-01'}]}};
  const r = TAX.capitalGains(src, null, 2026);
  assert.strictEqual(r.label, '2026-27');
  const s = r.rows.find(x => x.kind === 'equity');
  assert.strictEqual(s.lt.qty, 10); assert.strictEqual(Math.round(s.lt.proceeds - s.lt.cost), 1000);   // 10 × 200 − 1000
  assert.strictEqual(s.st.qty, 5); assert.strictEqual(Math.round(s.st.proceeds - s.st.cost), 250);     // 5 × 200 − 750
  assert.strictEqual(r.totals.missing, 1);
  assert.strictEqual(r.exemptLeft, 124000);
  const r2 = TAX.capitalGains(src, null, 2026, {'Example Liquid Fund Direct Growth|2026-07-01': {cost: 5000, date: '2025-01-01'}});
  const d = r2.rows.find(x => x.kind === 'debt');
  assert.strictEqual(r2.totals.missing, 0); assert.strictEqual(Math.round(r2.totals.slabST), 500);      // debt bought after Apr 2023: slab
  assert.ok(d.entered);
});

test('harvest suggests long-term lots up to the room left', () => {
  const H = [{name: 'Example', cls: 'in_stock', account: 'Groww', qty: 20, value: 4000, lots: [{date: '2024-01-10', qty: 10, cost: 1000}, {date: '2026-10-01', qty: 10, cost: 1900}]}];
  const h = TAX.harvest(H, '2026-11-30', 600);
  assert.strictEqual(h.length, 1); assert.strictEqual(h[0].gain, 1000); assert.strictEqual(h[0].take, 600); assert.strictEqual(+h[0].takeQty.toFixed(1), 6);
});

test('Schedule FA from monthly statements', () => {
  const src = {
    usTrades: {trades: [{symbol: 'ABC', side: 'buy', qty: 1, amount: 100, date: '2024-06-10'}, {symbol: 'ABC', side: 'buy', qty: 1, amount: 120, date: '2025-03-03'}, {symbol: 'XYZ', side: 'buy', qty: 2, amount: 50, date: '2025-02-01'}, {symbol: 'XYZ', side: 'sell', qty: 2, amount: 60, date: '2025-08-05'}]},
    usHist: {
      '2024-12': {asOf: '2024-12-31', totalUsd: 110, cash: 5, h: [{symbol: 'ABC', name: 'Abc', qty: 1, valueUsd: 110}], div: []},
      '2025-06': {asOf: '2025-06-30', totalUsd: 330, cash: 0, h: [{symbol: 'ABC', name: 'Abc', qty: 2, valueUsd: 270}, {symbol: 'XYZ', name: 'Xyz', qty: 2, valueUsd: 60}], div: [{date: '2025-06-15', symbol: 'ABC', usd: 1, kind: 'div'}, {date: '2025-06-15', symbol: 'ABC', usd: -0.25, kind: 'tax'}]},
      '2025-12': {asOf: '2025-12-31', totalUsd: 250, cash: 60, h: [{symbol: 'ABC', name: 'Abc', qty: 2, valueUsd: 250}], div: []},
    }};
  const rates = {'2024-06-10': 83, '2025-02-01': 86, '2025-03-03': 87, '2025-06-15': 85.5, '2025-06-30': 85.6, '2025-08-05': 87.5, '2025-12-31': 89.5};
  const r = TAX.scheduleFA(src, rates, 2025);
  const abc = r.rows.find(x => x.symbol === 'ABC'), xyz = r.rows.find(x => x.symbol === 'XYZ');
  assert.strictEqual(abc.acquired, '2024-06-10');
  assert.strictEqual(Math.round(abc.initial.inr), 100 * 83 + 120 * 87);
  assert.strictEqual(abc.peak.usd, 270); assert.strictEqual(abc.peak.date, '2025-06-30');
  assert.strictEqual(Math.round(abc.closing.inr), Math.round(250 * 89.5));
  assert.strictEqual(abc.dividends.usd, 1); assert.strictEqual(abc.dividends.withheldUsd, 0.25);
  assert.strictEqual(xyz.closing.usd, 0); assert.strictEqual(Math.round(xyz.sales.inr), Math.round(60 * 87.5));
  assert.strictEqual(r.account.closing.usd, 310); assert.strictEqual(r.account.peak.usd, 330);
  assert.ok(r.complete);
});

test('XIRR', () => {
  assert.ok(Math.abs(TAX.xirr([['2025-01-01', -1000], ['2026-01-01', 1100]]) - 0.10) < 1e-6);
  assert.strictEqual(TAX.xirr([['2025-01-01', -1000]]), null);
});
