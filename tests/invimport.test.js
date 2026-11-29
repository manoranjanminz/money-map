// Run with: node --test tests/invimport.test.js  (from the repository root)
// All data here is made up. It copies the layout of real statements, never their contents.
const test = require('node:test'), assert = require('node:assert');
const IMP = require('../src/invimport.js'), INV = require('../src/invest.js');

const L = (p, y, ...items) => ({p, y, items: items.map(([x, str]) => ({x, str}))});
// A CDSL CAS as pdf.js reads it: account list, then one holdings section per demat account, then MF folios
const CAS = [
  L(1, 730, [40, 'CONSOLIDATED ACCOUNT STATEMENT (CAS) FOR SECURITIES HELD IN DEMAT']),
  L(1, 700, [40, 'Central Depository Services (India) Limited']),
  L(2, 560, [40, 'Statement for the period from 01-Oct-2026 to 31-Oct-2026']),
  L(4, 620, [24, 'DP Name : TESTBROKE PRIVATE LIMITED'], [360, 'DP ID : 11111111  CLIENT ID : 00000001']),
  L(4, 500, [24, 'DP Name : GROWW INVEST TECH PRIVATE LIMITED'], [360, 'DP ID : 22222222  CLIENT ID : 00000002']),
  // section 1: name printed in bold twice, so the letters come out interleaved
  L(7, 360, [20, 'DP Name : TTEESSTTBBRROOKKEE'], [400, 'BO ID :  1111111100000001']),
  L(7, 252, [120, 'HOLDING STATEMENT AS ON 31-10-2026']),
  L(7, 180, [101, 'ALPHA INDUSTRIES LIMITED#NEW']),
  L(7, 166, [21, 'INE000A01011'], [270, '4.000'], [327, '--'], [367, '--'], [417, '--'], [450, '4.000'], [485, '500.0000'], [543, '2,000.00']),
  L(7, 152, [101, 'EQUITY SHARES WITH FACE VALUE']),
  L(7, 113, [23, 'Portfolio Value ` 2,000.00 as on 31-10-2026']),
  // section 2: Groww, with one transaction row that must not count as a holding
  L(8, 550, [20, 'DP Name : GGRROOWWWW'], [400, 'BO ID :  2222222200000002']),
  L(8, 433, [21, 'INF000Z01AB1'], [222, '11 09102026C001'], [315, '09-10-2026'], [372, '90.000'], [420, '10.000'], [484, '--'], [503, '100.000'], [573, '0']),
  L(8, 134, [21, 'INE000A01011'], [265, '10.000'], [327, '--'], [367, '--'], [417, '--'], [445, '10.000'], [480, '500.0000'], [538, '5,000.00']),
  L(8, 120, [101, 'ALPHA INDUSTRIES LIMITED#NEW']),
  L(9, 290, [101, 'BETA BANK LIMITED # EQUITY']),
  L(9, 278, [21, 'INE000B01022'], [265, '31.000'], [327, '--'], [367, '--'], [417, '--'], [445, '31.000'], [485, '100.0000'], [538, '3,100.00']),
  L(9, 266, [101, 'SHARES']),
  L(9, 250, [101, 'TESTFUND AMC LTD#TESTFUND MF-']),
  L(9, 240, [21, 'INF000Z01AB1'], [255, '100.000'], [327, '--'], [367, '--'], [417, '--'], [435, '100.000'], [495, '12.5000'], [543, '1,250.00']),
  L(9, 230, [101, 'TESTFUND NIFTY 50 INDEX FUND-DIRECT-GROWTH']),
  L(9, 200, [23, 'Portfolio Value ` 9,250.00 as on 31-10-2026']),
  // MF folios held with the fund house (pdf.js may join the ISIN and folio into one piece)
  L(12, 330, [32, 'Scheme Name'], [131, 'ISIN'], [186, 'Folio No.'], [298, 'NAV (₹)']),
  L(12, 302, [22, 'ABCD - Gamma Flexi']),
  L(12, 293, [22, 'Cap Fund - Direct'], [112, 'INF000Y01CD2 1234567/89'], [260, '50.5'], [305, '20.0000'], [368, '800.00'], [438, '1,010.00'], [503, '210.00'], [556, '26.25']),
  L(12, 284, [22, 'Plan Growth']),
  L(13, 434, [22, 'Grand Total'], [361, '800.00'], [431, '1,010.00']),
];

test('CAS: accounts, holdings, values and the statement date', () => {
  assert.strictEqual(IMP.detectPdf(CAS), 'cas');
  const r = IMP.parseCAS(CAS);
  assert.strictEqual(r.asOf, '2026-10-31');
  assert.deepStrictEqual(r.holdings.map(h => [h.account, h.isin, h.qty, h.value]), [
    ['Testbroke', 'INE000A01011', 4, 2000], ['Groww', 'INE000A01011', 10, 5000], ['Groww', 'INE000B01022', 31, 3100],
    ['Groww', 'INF000Z01AB1', 100, 1250], ['MF folios', 'INF000Y01CD2', 50.5, 1010]]);
  assert.strictEqual(r.total, 12360);
  const names = r.holdings.map(h => h.name);
  assert.deepStrictEqual(names, ['Alpha Industries', 'Alpha Industries', 'Beta Bank', 'Testfund Nifty 50 Index Fund', 'Gamma Flexi Cap Fund']);
  assert.strictEqual(r.holdings[4].cost, 800);
});

const growwRows = [
  ['Name', 'Test Person'], [], ['Order history for stocks from 01-04-2020 to 28-11-2026'], [],
  ['Stock name', 'Symbol', 'ISIN', 'Type', 'Quantity', 'Value', 'Exchange', 'Exchange Order Id', 'Execution date and time', 'Order status'],
  ['ALPHA INDUSTRIES LTD', 'ALPHA', 'INE000A01003', 'BUY', 2, 3000, 'NSE', '1', '11-05-2021 02:26 PM', 'Executed'],   // before a 5-for-1 split (old ISIN)
  ['BETA BANK LTD', 'BETA', 'INE000B01022', 'BUY', 10, 1200, 'NSE', '2', '12-05-2022 09:42 AM', 'Executed'],
  ['BETA BANK LTD', 'BETA', 'INE000B01022', 'BUY', 10, 1000, 'NSE', '3', '18-05-2023 03:24 PM', 'Executed'],
  ['BETA BANK LTD', 'BETA', 'INE000B01022', 'SELL', 5, 600, 'NSE', '4', '18-05-2024 03:27 PM', 'Executed'],
  ['BETA BANK LTD', 'BETA', 'INE000B01022', 'BUY', 5, 9999, 'NSE', '5', '19-05-2024 03:27 PM', 'Rejected'],
];
const mfRows = [[], ['Personal Details'], ['TRANSACTIONS FROM Apr 01 2019 TO Nov 29 2026'], [],
  ['Scheme Name', 'Transaction Type', 'Units', 'NAV', 'Amount', 'Date'], [],
  ['Testfund Nifty 50 Index Fund Direct Growth', 'PURCHASE', '90', '10', '900', '01 Jan 2025'],
  ['Testfund Nifty 50 Index Fund Direct Growth', 'PURCHASE', '10', '11', '110', '09 Oct 2026'],
  ['Testfund Nifty Next 50 Index Fund Direct Growth', 'PURCHASE', '5', '10', '50', '09 Oct 2026']];
const usRows = [['Total Trades', 3], [], ['Trade Date', 'Ticker', 'Side', 'Quantity', '($) Price', '($) Amount', '($) Commission', 'Status', 'Broker'],
  ['2026-10-12', 'ABCD', 'Buy', 0.5, 20, 10, 0.03, 'FILLED', 'X'], ['2022-10-06', 'ABCD', 'Buy', 1, 10, 10, 0, 'FILLED', 'X'], ['2022-10-06', 'EFGH', 'Buy', 1, 5, 5, 0, 'CANCELLED', 'X']];

test('order histories: detected, executed orders only, dates read', () => {
  assert.strictEqual(IMP.detectSheet(growwRows), 'groww-stocks');
  assert.strictEqual(IMP.detectSheet(mfRows), 'groww-mf');
  assert.strictEqual(IMP.detectSheet(usRows), 'us-trades');
  const g = IMP.parseGrowwStocks(growwRows);
  assert.strictEqual(g.length, 4);
  assert.deepStrictEqual(g[0], {isin: 'INE000A01003', symbol: 'ALPHA', name: 'ALPHA INDUSTRIES LTD', side: 'buy', qty: 2, amount: 3000, date: '2021-05-11'});
  assert.strictEqual(IMP.parseGrowwMF(mfRows)[0].date, '2025-01-01');
  const u = IMP.parseUsTrades(usRows);
  assert.deepStrictEqual(u.map(t => [t.symbol, t.date]), [['ABCD', '2022-10-06'], ['ABCD', '2026-10-12']]);
});

test('first in, first out: sells use up the oldest purchases', () => {
  const f = IMP.fifo(IMP.parseGrowwStocks(growwRows).filter(t => t.isin === 'INE000B01022'));
  assert.strictEqual(f.qty, 15);
  assert.strictEqual(f.cost, 600 + 1000);           // half of the first lot (₹600) + the second lot
  assert.strictEqual(f.lots[0].date, '2022-05-12');
});

test('splits and bonuses are recognised only when the share count lands exactly', () => {
  assert.strictEqual(IMP.splitFactor(2, 10), 5);    // 5-for-1 split
  assert.strictEqual(IMP.splitFactor(7, 14), 2);    // 1:1 bonus
  assert.strictEqual(IMP.splitFactor(2, 20), 10);   // split and bonus together
  assert.strictEqual(IMP.splitFactor(70, 93), 0);   // not a clean ratio: something else happened
  assert.strictEqual(IMP.splitFactor(10, 8), 0);
});

test('build: costs from orders, split across ISIN change, partial and unknown costs flagged', () => {
  const src = {cas: IMP.parseCAS(CAS), gStocks: {trades: IMP.parseGrowwStocks(growwRows)}, gMF: {trades: IMP.parseGrowwMF(mfRows)}};
  const b = IMP.build(src, {});
  const by = k => b.holdings.find(h => h.key === k);
  // Alpha: 2 shares bought under the old ISIN became 10 after a 5-for-1 split; total cost unchanged
  assert.strictEqual(by('Groww|INE000A01011').invested, 3000);
  assert.ok(by('Groww|INE000A01011').costOk);
  assert.match(by('Groww|INE000A01011').note, /split or bonus/);
  // Beta: orders explain 15 of 31 shares, so the cost is only partly known
  assert.strictEqual(by('Groww|INE000B01022').costOk, false);
  assert.strictEqual(by('Groww|INE000B01022').invested, 1600);
  // the fund in demat matches its Groww orders by name (not the "Next 50" one)
  assert.strictEqual(by('Groww|INF000Z01AB1').invested, 1010);
  assert.strictEqual(by('Groww|INF000Z01AB1').cls, 'mf');
  // another broker has no order history: cost unknown; the folio brings its own cost
  assert.strictEqual(by('Testbroke|INE000A01011').costOk, false);
  assert.strictEqual(by('MF folios|INF000Y01CD2|1234567/89').invested, 800);
  // your own figure wins
  const b2 = IMP.build(src, {'Groww|INE000B01022': {invested: 3100}});
  assert.strictEqual(b2.holdings.find(h => h.key === 'Groww|INE000B01022').invested, 3100);
  assert.ok(b2.holdings.find(h => h.key === 'Groww|INE000B01022').costOk);
  // gain leaves out holdings whose cost isn't known
  const s = INV.summary(b.holdings);
  assert.strictEqual(s.unknownCount, 2);
  assert.strictEqual(s.invested, 3000 + 1010 + 800);
  assert.strictEqual(s.gain, (5000 + 1250 + 1010) - (3000 + 1010 + 800));
});

const US = [
  L(1, 455, [36, 'Account No: 000000000'], [371, 'Monthly Statement'], [696, 'Period: OCTOBER - 2026']),
  L(1, 440, [36, 'INDMONEY GLOBAL (IFSC) PRIVATE LIMITED']),
  L(3, 552, [37, 'Holdings']),
  L(3, 535, [37, 'Symbol'], [83, 'Description'], [390, 'Quantity'], [459, 'Market Price'], [532, 'Market Value'], [606, 'Cost Price'], [667, 'Unrealized'], [730, 'TD Cost Basis']),
  L(3, 519, [37, '*Cash'], [83, 'USD'], [440, '$ --'], [512, '$ --'], [563, '-$5.00'], [648, '$ --'], [710, '$ --'], [792, '$ --']),
  L(3, 502, [37, 'ABCD'], [83, 'ABCD WIDGETS INC COM'], [398, '1.5'], [492, '$30.00'], [572, '$45.00'], [628, '$13.33'], [695, '$25.00'], [777, '$20.00']),
  L(3, 485, [37, 'VXYZ'], [83, 'VANGUARD TEST FDS S&P 500 ETF SHS'], [398, '0.1'], [492, '$500.00'], [572, '$50.00'], [628, '$600.00'], [697, '-$10.00'], [777, '$60.00']),
  L(5, 400, [37, 'Income']),
];

test('US statement: holdings, dollar values, ETFs, month-end date', () => {
  assert.strictEqual(IMP.detectPdf(US), 'us-statement');
  const r = IMP.parseUsStatement(US);
  assert.strictEqual(r.asOf, '2026-10-31');
  assert.deepStrictEqual(r.holdings.map(h => [h.symbol, h.name, h.qty, h.valueUsd, h.costUsd, h.etf]),
    [['ABCD', 'Abcd Widgets', 1.5, 45, 20, false], ['VXYZ', 'Vanguard Test Fds S&P 500 ETF', 0.1, 50, 60, true]]);
  assert.strictEqual(r.totalUsd, 95);
});

test('US cost in rupees uses the rate of the month each dollar went in', () => {
  const src = {us: IMP.parseUsStatement(US), usTrades: {trades: IMP.parseUsTrades(usRows)}};
  const a = IMP.build(src, {}).holdings.find(h => h.symbol === 'ABCD');
  const fxAvg = (10 * IMP.fxFor('2022-10') + 10 * IMP.fxFor('2026-10')) / 20;
  assert.ok(Math.abs(a.invested - 20 * fxAvg) < 0.01);
  assert.ok(Math.abs(a.value - 45 * IMP.fxFor('2026-10')) < 0.01);
  // without the trades report, the statement month's rate is used and the note says so
  const b = IMP.build({us: IMP.parseUsStatement(US)}, {}).holdings.find(h => h.symbol === 'ABCD');
  assert.ok(Math.abs(b.invested - 20 * IMP.fxFor('2026-10')) < 0.01);
  assert.match(b.note, /rate/);
});

test('fund names: numbers must match, so Nifty 50 never matches Nifty Next 50 or Nifty 100', () => {
  assert.strictEqual(IMP.similarity('Navi Nifty 50 Index Fund', 'Navi Nifty Bank Index Fund'), 0);
  assert.strictEqual(IMP.similarity('ICICI Prudential Nifty 50 Index Fund', 'ICICI Prudential Nifty Next 50 Index Direct Growth') < 0.75, true);
  assert.strictEqual(IMP.similarity('ICICI PRU NIFTY NEXT 50 INDEX FUND', 'ICICI Prudential Nifty Next 50 Index Direct Growth'), 1);
  assert.strictEqual(IMP.cleanFundName('Motilal Oswal S and P 500 Index Fund - Direct Plan Growth'), 'Motilal Oswal S&P 500 Index Fund');
  assert.strictEqual(IMP.cleanCasName('HDFC BANK LIMITED#NEW EQUITY SHARES', false), 'HDFC Bank');
  assert.strictEqual(IMP.cleanUsName('ELI LILLY & CO COM'), 'Eli Lilly');
});

test('company events: bonus, demerger and merger are replayed in date order', () => {
  const T = (isin, side, qty, amount, date) => ({isin, side, qty, amount, date});
  const events = [
    {type: 'merger', from: 'INE000M01011', to: 'INE000N01011', record: '2023-07-13', get: 42, per: 25},
    {type: 'bonus', isin: 'INE000N01011', record: '2025-08-27', get: 1, per: 1},
    {type: 'demerger', from: 'INE000P01011', to: 'INE000Q01011', record: '2025-01-06', get: 1, per: 10, costShare: 0.25},
  ];
  const sim = IMP.simulate([
    T('INE000M01011', 'buy', 4, 10000, '2022-01-07'),        // 4 of the merged company → 6 shares (fraction paid in cash)
    T('INE000N01011', 'buy', 10, 15000, '2024-01-18'),
    T('INE000N01011', 'buy', 5, 4000, '2025-08-27'),          // bought on the record date: no bonus for these
    T('INE000P01011', 'buy', 34, 13600, '2024-02-01'),        // 34 parent shares → 3 demerged shares
  ], events);
  const q = k => sim.lots[k].reduce((s, l) => s + l.qty, 0), c = k => sim.lots[k].reduce((s, l) => s + l.cost, 0);
  assert.ok(Math.abs(q('INE000N01011') - ((6 + 10) * 2 + 5)) < 1e-6);
  assert.ok(Math.abs(c('INE000N01011') - (10000 * 6 / 6.72 + 15000 + 4000)) < 0.01);
  assert.ok(Math.abs(q('INE000Q01011') - 3) < 1e-6);
  assert.ok(Math.abs(c('INE000Q01011') - 13600 * 0.25 * 3 / 3.4) < 0.01);
  assert.ok(Math.abs(c('INE000P01011') - 13600 * 0.75) < 0.01);
  assert.strictEqual(sim.lots.INE000Q01011[0].date, '2024-02-01');   // demerged shares keep the parent's purchase date
});

test('newest purchases cover a fund whose older history is missing', () => {
  const buys = [{date: '2026-02-09', qty: 100, amount: 1000}, {date: '2026-03-09', qty: 100, amount: 1100}, {date: '2026-10-09', qty: 50, amount: 600}];
  const r = IMP.newestLots(buys, 175);
  assert.strictEqual(r.qty, 175);
  assert.strictEqual(r.cost, 600 + 1100 + 250);
  assert.strictEqual(r.lots[0].date, '2026-02-09');
});

test('newer prices revalue holdings by quantity; older ones are ignored', () => {
  const H = [
    {src: 'cas', isin: 'INE000A01011', name: 'Alpha', qty: 10, value: 5000, invested: 4000, asOf: '2026-10-31'},
    {src: 'cas', isin: 'INF000Y01CD2', name: 'Gamma Fund', qty: 50.5, value: 1010, asOf: '2026-10-31'},
    {src: 'us', symbol: 'ABCD', name: 'Abcd', qty: 1.5, value: 4300, valueUsd: 45, fx: 95.5, asOf: '2026-10-31'},
    {src: 'manual', name: 'Gold', cls: 'gold', value: 100000, asOf: '2026-11-01'},
  ];
  const out = IMP.applyPrices(H, {in: {INE000A01011: [550, '2026-11-27'], INF000Y01CD2: [19, '2026-10-30']}, us: {ABCD: [32, '2026-11-28']}, fx: {rate: 94, date: '2026-11-27'}});
  assert.strictEqual(out[0].value, 5500);
  assert.strictEqual(out[0].stmtValue, 5000);
  assert.strictEqual(out[0].asOf, '2026-11-27');
  assert.strictEqual(out[1].value, 1010);               // NAV older than the statement: keep the statement value
  assert.strictEqual(out[2].value, 1.5 * 32 * 94);
  assert.strictEqual(out[2].valueUsd, 48);
  assert.strictEqual(out[3], H[3]);                     // hand-added holdings are left alone
});
