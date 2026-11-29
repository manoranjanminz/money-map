/* ===== Money Map investments: portfolio maths (pure functions, no DOM) ===== */
const INV = (() => {
  // What kind of thing a holding is. `single` = one company, so concentration matters; funds and ETFs are already spread out.
  const CLASSES = [
    {k: 'in_stock', n: 'Indian stocks', e: '🇮🇳', ccy: 'INR', single: true},
    {k: 'mf', n: 'Mutual funds', e: '🧺', ccy: 'INR', single: false},
    {k: 'in_etf', n: 'Indian ETFs', e: '📦', ccy: 'INR', single: false},
    {k: 'us_stock', n: 'US stocks', e: '🇺🇸', ccy: 'USD', single: true},
    {k: 'us_etf', n: 'US ETFs', e: '🌎', ccy: 'USD', single: false},
    {k: 'gold', n: 'Gold', e: '🪙', ccy: 'INR', single: false},
    {k: 'epf', n: 'EPF / PF', e: '🏛️', ccy: 'INR', single: false},
    {k: 'us_cash', n: 'US cash', e: '💵', ccy: 'USD', single: false},
    {k: 'other', n: 'Other', e: '📁', ccy: 'INR', single: false},
  ];
  const CLASS = Object.fromEntries(CLASSES.map(c => [c.k, c]));
  const ACCOUNTS = ['Groww', 'INDstocks', 'INDmoney US', 'At home', 'Bank locker', 'EPFO', 'Other'];
  const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[₹$,\s]/g, '')); return isFinite(n) ? n : 0; };
  const norm = s => String(s || '').toLowerCase().replace(/\b(ltd|limited|inc|corp|corporation|plc|the)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

  function clean(h){
    const cls = CLASS[h.cls] ? h.cls : 'other';
    return {
      id: h.id || ('h' + Math.random().toString(36).slice(2, 10)),
      name: String(h.name || '').trim() || 'Unnamed holding',
      cls, account: String(h.account || 'Other').trim() || 'Other',
      isin: String(h.isin || '').trim().toUpperCase(), symbol: String(h.symbol || '').trim().toUpperCase(),
      qty: num(h.qty), invested: Math.max(0, num(h.invested)), value: Math.max(0, num(h.value)),
      asOf: h.asOf || null, src: h.src || 'manual',
      // imported holdings carry where their numbers came from; costOk=false means we don't know the full cost yet
      costOk: h.costOk !== false, note: h.note || '', key: h.key || '', folio: h.folio || '',
      ...(h.valueUsd != null ? {valueUsd: num(h.valueUsd), costUsd: num(h.costUsd), fx: num(h.fx), fxCost: num(h.fxCost)} : {}),
      ...(Array.isArray(h.lots) ? {lots: h.lots} : {}),
      // added by hand: when it was bought, and for gold its purity in carats (24, 22, 18)
      ...(/^\d{4}-\d{2}-\d{2}$/.test(h.bought || '') ? {bought: h.bought} : {}),
      ...([24, 22, 18].includes(+h.purity) ? {purity: +h.purity} : {}),
      ...(h.stmtValue != null ? {stmtValue: num(h.stmtValue), stmtAsOf: h.stmtAsOf || null, price: num(h.price), priced: h.priced || ''} : {}),
    };
  }
  // The same company or fund held in two accounts (e.g. Groww and INDstocks) is one position.
  const keyOf = h => h.isin ? 'isin:' + h.isin : h.symbol ? `sym:${h.cls}:${h.symbol}` : `name:${h.cls}:${norm(h.name)}`;

  function positions(holdings){
    const map = new Map();
    for(const raw of holdings){
      const h = clean(raw), k = keyOf(h);
      let p = map.get(k);
      if(!p){ p = {key: k, name: h.name, cls: h.cls, isin: h.isin, symbol: h.symbol, accounts: [], qty: 0, invested: 0, value: 0, parts: []}; map.set(k, p); }
      p.qty += h.qty; p.invested += h.invested; p.value += h.value; p.parts.push(h);
      if(!p.accounts.includes(h.account)) p.accounts.push(h.account);
      if(h.name.length > p.name.length && p.name === 'Unnamed holding') p.name = h.name;
    }
    return [...map.values()].map(p => ({...p, gain: p.value - p.invested, gainPct: p.invested > 0 ? (p.value - p.invested) / p.invested : null}))
      .sort((a, b) => b.value - a.value);
  }

  function groupBy(holdings, keyFn, labelFn){
    const m = new Map();
    for(const h of holdings){ const k = keyFn(h); const g = m.get(k) || {k, n: labelFn(k), value: 0, invested: 0, knownValue: 0, count: 0}; g.value += h.value; if(h.costOk){ g.invested += h.invested; g.knownValue += h.value; } g.count++; m.set(k, g); }
    const total = holdings.reduce((s, h) => s + h.value, 0);
    return [...m.values()].map(g => ({...g, share: total > 0 ? g.value / total : 0})).sort((a, b) => b.value - a.value);
  }

  function summary(holdings){
    const H = holdings.map(clean);
    const value = H.reduce((s, h) => s + h.value, 0);
    // gain only counts holdings whose full cost is known; the rest would make it look bigger than it is
    const K = H.filter(h => h.costOk), invested = K.reduce((s, h) => s + h.invested, 0), knownValue = K.reduce((s, h) => s + h.value, 0);
    const U = H.filter(h => !h.costOk);
    // how fresh the prices are: market holdings only (EPF or gold added by hand are valued on their own schedule)
    const dates = H.filter(h => h.src !== 'manual').map(h => h.asOf).filter(Boolean).sort();
    return {
      count: positions(H).length, value, invested, knownValue, gain: knownValue - invested, gainPct: invested > 0 ? (knownValue - invested) / invested : null,
      unknownCount: U.length, unknownValue: U.reduce((s, h) => s + h.value, 0),
      byClass: groupBy(H, h => h.cls, k => CLASS[k].n),
      byAccount: groupBy(H, h => h.account, k => k),
      byCcy: groupBy(H, h => CLASS[h.cls].ccy, k => k === 'USD' ? 'US dollar' : 'Indian rupee'),
      oldest: dates[0] || null, newest: dates[dates.length - 1] || null,
    };
  }

  // Largest positions and which single companies are over your limit (default 15% of the portfolio).
  const NOT_MARKET = new Set(['epf', 'gold', 'us_cash', 'other']);
  function concentration(holdings, limit = 0.15){
    // shares and funds only: EPF, gold and cash can be big without being the risk this is about
    const P = positions(holdings), total = P.reduce((s, p) => s + p.value, 0);
    const rows = P.filter(p => !NOT_MARKET.has(p.cls)).map(p => ({...p, share: total > 0 ? p.value / total : 0, single: CLASS[p.cls].single}));
    rows.forEach(r => { r.over = r.single && r.share > limit; });
    const top5 = rows.slice(0, 5).reduce((s, r) => s + r.share, 0);
    return {rows, total, limit, over: rows.filter(r => r.over), top5, multiAccount: rows.filter(r => r.accounts.length > 1)};
  }

  return {CLASSES, CLASS, ACCOUNTS, clean, keyOf, positions, summary, concentration, num};
})();
if(typeof module !== 'undefined') module.exports = INV;
