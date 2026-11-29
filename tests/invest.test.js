// Run with: node --test tests/invest.test.js  (from the repository root)
const test = require('node:test'), assert = require('node:assert');
const I = require('../src/invest.js');

const H = [
  {name: 'HDFC Bank Ltd', cls: 'in_stock', account: 'Groww', isin: 'INE040A01034', qty: 10, invested: 15000, value: 17000},
  {name: 'HDFC Bank', cls: 'in_stock', account: 'INDstocks', isin: 'ine040a01034', qty: 5, invested: 8000, value: 8500},
  {name: 'Parag Parikh Flexi Cap Fund', cls: 'mf', account: 'Groww', invested: 50000, value: 62000},
  {name: 'Apple Inc', cls: 'us_stock', account: 'INDmoney US', symbol: 'aapl', qty: 3, invested: 40000, value: 52500},
  {name: 'Nifty 50 ETF', cls: 'in_etf', account: 'Groww', invested: 10000, value: 10000},
];

test('same ISIN in two accounts becomes one position', () => {
  const P = I.positions(H);
  const hdfc = P.find(p => p.isin === 'INE040A01034');
  assert.strictEqual(P.length, 4);
  assert.deepStrictEqual(hdfc.accounts, ['Groww', 'INDstocks']);
  assert.strictEqual(hdfc.qty, 15);
  assert.strictEqual(hdfc.value, 25500);
  assert.strictEqual(hdfc.invested, 23000);
});

test('without ISIN, symbol or name (ignoring Ltd/Inc) matches within the same kind', () => {
  const P = I.positions([
    {name: 'Infosys Ltd', cls: 'in_stock', account: 'Groww', value: 100},
    {name: 'INFOSYS LIMITED', cls: 'in_stock', account: 'INDstocks', value: 50},
    {name: 'Infosys', cls: 'us_stock', account: 'INDmoney US', value: 10},   // the US ADR is a different holding
  ]);
  assert.strictEqual(P.length, 2);
  assert.strictEqual(P[0].value, 150);
});

test('summary: totals, gain, allocation by kind, account and currency', () => {
  const s = I.summary(H);
  assert.strictEqual(s.value, 150000);
  assert.strictEqual(s.invested, 123000);
  assert.strictEqual(s.gain, 27000);
  assert.strictEqual(s.count, 4);
  const mf = s.byClass.find(g => g.k === 'mf');
  assert.ok(Math.abs(mf.share - 62000 / 150000) < 1e-9);
  assert.strictEqual(s.byAccount[0].k, 'Groww');
  assert.strictEqual(s.byAccount[0].value, 89000);
  assert.strictEqual(s.byCcy.find(g => g.k === 'USD').value, 52500);
});

test('concentration flags single companies over the limit, not funds', () => {
  const c = I.concentration(H, 0.15);
  // HDFC Bank 17%, Apple 35% are single companies over 15%; the fund at 41% is not flagged
  assert.deepStrictEqual(c.over.map(r => r.name).sort(), ['Apple Inc', 'HDFC Bank Ltd']);
  assert.strictEqual(c.rows[0].cls, 'mf');
  assert.strictEqual(c.rows[0].over, false);
  assert.strictEqual(c.multiAccount.length, 1);
});

test('bad or missing numbers are treated as zero, unknown kinds as Other', () => {
  const h = I.clean({name: '', cls: 'crypto', value: '₹1,25,000', invested: 'abc'});
  assert.strictEqual(h.cls, 'other');
  assert.strictEqual(h.value, 125000);
  assert.strictEqual(h.invested, 0);
  assert.strictEqual(h.name, 'Unnamed holding');
  const s = I.summary([]);
  assert.strictEqual(s.value, 0);
  assert.strictEqual(s.gainPct, null);
});
