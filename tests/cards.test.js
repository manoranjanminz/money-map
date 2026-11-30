// Run with: node --test tests/cards.test.js  (from the repository root)
// All spending here is made up.
const test = require('node:test'), assert = require('node:assert');
const C = require('../src/cards.js');
const M = o => Object.assign(Object.fromEntries(C.ALL.map(k => [k, 0])), o);

test('caps: SBI Cashback stops at ₹2,000 online, nothing past the cap', () => {
  const c = C.BY['sbi-cashback'];
  assert.strictEqual(C.monthRewards(c, M({amazon: 30000}), {}).total, 1500);
  assert.strictEqual(C.monthRewards(c, M({amazon: 60000}), {}).total, 2000);
  assert.strictEqual(C.monthRewards(c, M({rent: 20000, fuel: 5000}), {}).total, 0);
});

test('past a cap the rest falls to the base rate (HDFC Millennia)', () => {
  const r = C.monthRewards(C.BY['hdfc-millennia'], M({amazon: 30000}), {});
  assert.strictEqual(r.total, 1000 + 100);   // 5% capped at 1,000 on 20,000, then 1% on the other 10,000
});

test('points are valued by how you redeem them', () => {
  const c = C.BY['regalia-gold'];
  assert.strictEqual(+C.monthRewards(c, M({offline: 10000}), {redeem: 'travel'}).total.toFixed(2), 125);
  assert.strictEqual(+C.monthRewards(c, M({offline: 10000}), {redeem: 'cash'}).total.toFixed(2), 87.5);
});

test('tiers on monthly spend (Axis Magnus): more points past ₹1.5 lakh a month', () => {
  const r = C.monthRewards(C.BY['axis-magnus'], M({offline: 200000}), {});
  assert.strictEqual(+r.total.toFixed(2), +((150000 * 0.06 + 50000 * 0.175) * 0.2).toFixed(2));
});

test('Airtel bill cashback is limited by cashback on other spends', () => {
  const c = C.BY['airtel-axis'];
  assert.strictEqual(C.monthRewards(c, M({telecom: 1000}), {airtel: true}).total, 0);
  assert.strictEqual(C.monthRewards(c, M({telecom: 1000, offline: 10000}), {airtel: true}).total, 100 + 200);
});

test('fee, waiver, forex and lounges in the yearly value', () => {
  const v = C.value(C.BY['sbi-cashback'], M({amazon: 10000, offline: 10000}), {});
  assert.ok(v.waived); assert.strictEqual(v.fee, 0); assert.strictEqual(v.rewards, (500 + 100) * 12);
  const w = C.value(C.BY['sbi-cashback'], M({amazon: 5000}), {});
  assert.ok(!w.waived); assert.strictEqual(Math.round(w.fee), Math.round(999 * 1.18));
  const f = C.value(C.BY['idfc-select'], M({intl: 10000}), {});
  assert.strictEqual(f.forex, 0);
  const g = C.value(C.BY['sbi-cashback'], M({intl: 10000}), {});
  assert.strictEqual(Math.round(g.forex), Math.round(120000 * 0.035 * 1.18));
  const l = C.value(C.BY['diners-black'], M({offline: 10000}), {loungeDom: 6, loungeIntl: 2});
  assert.strictEqual(l.lounges, 6 * 750 + 2 * 1500);
  const s = C.value(C.BY['scapia'], M({offline: 10000}), {loungeDom: 6});
  assert.strictEqual(s.lounges, 0);   // ₹20,000 a month needed
});

test('ranking and best pair', () => {
  const m = M({amazon: 8000, food: 6000, grocApp: 5000, offline: 15000, telecom: 1500});
  const r = C.rank(m, {});
  assert.ok(r.length > 10); assert.ok(r[0].net >= r[1].net);
  assert.ok(!r.some(x => x.card.invite || x.card.closed));
  const pr = C.bestPair(m, {});
  assert.ok(pr.net >= r[0].net - 1);
  assert.ok(Object.values(pr.assign).every(id => id === pr.a.id || id === pr.b.id));
});

test('monthly spend: divided by the days the statements cover, refunds taken off', () => {
  const tx = [
    {date: '2026-08-16', amount: 50000, desc: 'SALARY', cat: 'Salary'},           // statements start mid-August
    {date: '2026-09-05', amount: -1200, desc: 'UPI/BLINK COMMERCE', cat: 'Groceries'},
    {date: '2026-10-07', amount: -800, desc: 'ZOMATO', cat: 'Food & Dining'},
    {date: '2026-09-07', amount: -3000, desc: 'AMAZON PAY', cat: 'Shopping'},
    {date: '2026-09-20', amount: 1000, desc: 'AMAZON REFUND', cat: 'Refunds & Cashback'},
    {date: '2026-09-09', amount: -3000, desc: 'HP PETROL PUMP', cat: 'Transport & Fuel'},
    {date: '2026-09-10', amount: -5000, desc: 'MOM', cat: 'Family'},
    {date: '2026-10-12', amount: -1500, desc: 'IRCTC', cat: 'Travel'},
    {date: '2026-11-02', amount: -9999, desc: 'AMAZON', cat: 'Shopping'},       // this month: left out
  ];
  const r = C.fromTransactions(tx, 6, '2026-11-30');
  assert.strictEqual(r.from, '2026-08-16'); assert.strictEqual(r.to, '2026-10-31');
  assert.strictEqual(r.months, 2.5);                                              // 77 days, not 3 months
  const mo = 77 / 30.44, round = v => Math.round(v / mo / 100) * 100;
  assert.strictEqual(r.monthly.amazon, round(2000));
  assert.strictEqual(r.monthly.fuel, round(3000));
  assert.strictEqual(r.monthly.rail, round(1500));
  assert.strictEqual(r.refunds, Math.round(1000 / mo));
  assert.strictEqual(r.unmapped, Math.round(5000 / mo));
});

test('monthly spend: only this month on file still gives an average', () => {
  const r = C.fromTransactions([{date: '2026-11-01', amount: -3000, desc: 'ZOMATO', cat: 'Food & Dining'}, {date: '2026-11-15', amount: -3000, desc: 'ZOMATO', cat: 'Food & Dining'}], 6, '2026-11-30');
  assert.strictEqual(r.months, 0.5); assert.strictEqual(r.monthly.food, Math.round(6000 / (15 / 30.44) / 100) * 100);
});

test('my cards: past a cap the rest moves to the next-best card', () => {
  const r = C.plan([C.BY['hsbc-live-plus'], C.BY['sbi-cashback']], M({food: 20000, amazon: 3000, rent: 10000}), {});
  const food = r.buckets.find(b => b.k === 'food');
  assert.deepStrictEqual(food.parts.map(x => [x.id, x.amt]), [['hsbc-live-plus', 12000], ['sbi-cashback', 8000]]);
  assert.strictEqual(r.buckets.find(b => b.k === 'amazon').parts[0].id, 'sbi-cashback');
  assert.deepStrictEqual(r.unrewarded, ['rent']);
  assert.ok(r.net > r.single.net);
});

test('my cards: one card gets everything and matches its own value', () => {
  const m = M({amazon: 5000, offline: 5000}), c = C.BY['sbi-cashback'];
  const r = C.plan([c], m, {});
  assert.ok(Math.abs(r.net - C.value(c, m, {loungeDom: 0, loungeIntl: 0}).net) < 1);
  assert.strictEqual(C.plan([], m, {}), null);
});

test('best set: each extra card adds at least the minimum, and the plan uses every card', () => {
  const m = M({amazon: 2500, food: 3000, grocApp: 3000, travel: 4000, rail: 8000, utilities: 1500, offline: 5000});
  const sets = C.bestSet(m, {}, [], 4, 500);
  assert.ok(sets.length >= 2);
  sets.forEach((s, i) => {
    assert.strictEqual(s.cards.length, i + 1);
    if(i) assert.ok(s.plan.net - sets[i - 1].plan.net >= 500);
  });
  assert.ok(sets.some(s => s.cards.some(c => c.id.startsWith('irctc'))), 'train tickets bring in an IRCTC card');
  assert.deepStrictEqual(C.bestSet(M({}), {}), []);
});

test('monthly spend: a card statement covering fewer months is averaged over its own months', () => {
  const tx = [
    {date: '2026-08-01', amount: -500, desc: 'GROCERY STORE', cat: 'Groceries'},
    {date: '2026-10-31', amount: -500, desc: 'GROCERY STORE', cat: 'Groceries'},
    {date: '2026-10-01', amount: -2000, desc: 'AMAZON', cat: 'Shopping', src: 'card'},
    {date: '2026-10-31', amount: -1000, desc: 'AMAZON', cat: 'Shopping', src: 'card'},
    {date: '2026-10-10', amount: -700, desc: 'MY GYM', cat: 'Gym', custom: true},          // a category you made
    {date: '2026-10-11', amount: -300, desc: 'Vegetables', cat: 'Groceries', cash: true},       // cash: can't go on a card
  ];
  const r = C.fromTransactions(tx, 6, '2026-11-30');
  assert.strictEqual(r.monthly.amazon, Math.round(3000 / (31 / 30.44) / 100) * 100);         // one month of card, not three
  assert.deepStrictEqual(r.card, {from: '2026-10-01', to: '2026-10-31', months: 1});
  assert.ok(r.monthly.offline > 0, 'own category counted');
  const g = r.byCat.find(c => c.cat === 'Groceries'); assert.ok(g.cash > 0);
  const w = C.fromTransactions([{date: '2026-10-01', amount: -5000, desc: 'ATM', cat: 'Cash Withdrawal'}, {date: '2026-10-31', amount: -900, desc: 'RAVI', cat: 'Sent to People'}], 6, '2026-11-30');
  assert.strictEqual(w.monthly.offline, 0); assert.ok(w.unmapped > 5000);
});

test('every card says how its reward reaches you; cash-only leaves out coins and points', () => {
  for(const c of C.LIST) assert.ok(C.PAY[c.pay], c.id);
  const e = C.eligible({cashOnly: true, applyOnly: false});
  assert.ok(e.length > 5 && e.every(c => c.pay === 'bill' || c.pay === 'claim'));
  assert.ok(!e.some(c => c.id === 'irctc-sbi' || c.id === 'tata-neu-infinity'));
});

test('cards worth closing: a fee card that adds little over the others is suggested, free cards never', () => {
  const held = ['sbi-cashback', 'hdfc-millennia', 'idfc-millennia', 'axis-magnus'].map(id => C.BY[id]);
  const r = C.prune(held, M({amazon: 6000, food: 2000, offline: 5000}), {});
  const ids = r.steps.map(x => x.card.id);
  assert.ok(ids.includes('axis-magnus'));
  assert.ok(!ids.includes('idfc-millennia'));
  r.steps.forEach(x => assert.ok(x.gain >= 200));
  assert.ok(r.plan.net >= C.plan(held, M({amazon: 6000, food: 2000, offline: 5000}), {}).net);
});

test('worth adding: suggests a new card that pays for itself, never one you hold', () => {
  const held = [C.BY['idfc-millennia']];
  const m = M({amazon: 5000, food: 4000, grocApp: 4000, offline: 8000});
  const r = C.additions(held, m, {}, [], 2, 500);
  assert.ok(r.steps.length >= 1);
  assert.ok(r.steps.every(st => st.gain >= 400 && st.card.id !== 'idfc-millennia'));
  assert.ok(r.plan.net > C.plan(held, m, {}).net);
});
