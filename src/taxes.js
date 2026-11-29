/* ===== Money Map investments: tax reports (pure functions, no DOM) =====
   - Schedule FA (foreign assets) for the US account, per calendar year, from the monthly statements and the trades
     report. Rupee values use SBI's telegraphic-transfer buying rate (TTBR) on the date each figure belongs to.
   - Capital gains for an Indian financial year (April to March) from the order histories, first in first out,
     split into short and long term with the rules for each kind of investment.
   These are worksheets to fill the return from, not a filed return: check them against your broker's tax report. */
const TAX = (() => {
  const I = typeof IMP !== 'undefined' ? IMP : require('./invimport.js');
  const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
  const addMonths = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };

  // SBI TTBR on a date: that day's rate, or the last one published before it (weekends, holidays). rates: {date: rate}
  function ttbr(rates, d){
    if(rates){
      const x = new Date(d + 'T00:00:00Z');
      for(let i = 0; i < 10; i++){ const k = x.toISOString().slice(0, 10); if(rates[k] > 0) return {rate: rates[k], date: k, sbi: true}; x.setUTCDate(x.getUTCDate() - 1); }
    }
    return {rate: I.fxFor(d), date: d, sbi: false};   // fallback: monthly average, flagged
  }

  /* ---------- Schedule FA ---------- */
  // src.usHist: {YYYY-MM: {asOf, totalUsd, cash, account, div: [{date, symbol, usd, kind}], h: [{symbol, name, qty, valueUsd}]}}
  // src.usTrades.trades: [{symbol, side, qty, amount (USD), date}]
  function scheduleFA(src, rates, year){
    const Y = String(year), start = Y + '-01-01', end = Y + '-12-31';
    const months = Object.values(src.usHist || {}).sort((a, b) => a.asOf.localeCompare(b.asOf));
    const inYear = months.filter(m => m.asOf >= start && m.asOf <= end);
    const trades = ((src.usTrades && src.usTrades.trades) || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const names = {}; for(const m of months) for(const h of m.h || []) if(h.name) names[h.symbol] = h.name;
    for(const h of (src.us && src.us.holdings) || []) names[h.symbol] = names[h.symbol] || h.name;
    // lots held at some point in the year: what was left at the start (oldest sold first) plus that year's purchases
    const before = I.simulate(trades.filter(t => t.date < start).map(t => ({...t, isin: t.symbol})), []).lots;
    const syms = new Set();
    for(const m of inYear) for(const h of m.h || []) syms.add(h.symbol);
    for(const t of trades) if(t.date >= start && t.date <= end) syms.add(t.symbol);
    for(const k in before) if(before[k].some(l => l.qty > 1e-9)) syms.add(k);
    const rows = [];
    for(const sym of [...syms].sort()){
      const lots = (before[sym] || []).filter(l => l.qty > 1e-9).map(l => ({date: l.date, usd: l.cost}))
        .concat(trades.filter(t => t.symbol === sym && t.side === 'buy' && t.date >= start && t.date <= end).map(t => ({date: t.date, usd: t.amount})));
      let initUsd = 0, initInr = 0, first = '';
      for(const l of lots){ initUsd += l.usd; initInr += l.usd * ttbr(rates, l.date).rate; if(!first || l.date < first) first = l.date; }
      // peak: the highest month-end value in the year, or the value right after a purchase if higher
      let peak = {usd: 0, inr: 0, date: ''};
      const consider = (d, usd) => { const r = ttbr(rates, d), inr = usd * r.rate; if(inr > peak.inr) peak = {usd, inr, date: d}; };
      for(const m of inYear){ const h = (m.h || []).find(x => x.symbol === sym); if(h) consider(m.asOf, h.valueUsd); }
      for(const t of trades) if(t.symbol === sym && t.side === 'buy' && t.date >= start && t.date <= end){
        const before = months.filter(m => m.asOf < t.date).pop(), hb = before && (before.h || []).find(x => x.symbol === sym);
        consider(t.date, (hb ? hb.qty : 0) * (t.amount / t.qty) + t.amount);
      }
      const dec = inYear.find(m => m.asOf === end), hc = dec && (dec.h || []).find(x => x.symbol === sym);
      const rc = ttbr(rates, end), close = hc ? {usd: hc.valueUsd, inr: hc.valueUsd * rc.rate} : {usd: 0, inr: 0};
      let divUsd = 0, divInr = 0, taxUsd = 0;
      for(const m of inYear) for(const d of m.div || []) if(d.symbol === sym && d.date >= start && d.date <= end){
        if(d.kind === 'div'){ divUsd += d.usd; divInr += d.usd * ttbr(rates, d.date).rate; } else taxUsd += -d.usd;
      }
      let saleUsd = 0, saleInr = 0;
      for(const t of trades) if(t.symbol === sym && t.side === 'sell' && t.date >= start && t.date <= end){ saleUsd += t.amount; saleInr += t.amount * ttbr(rates, t.date).rate; }
      rows.push({symbol: sym, name: names[sym] || sym, acquired: first, initial: {usd: initUsd, inr: initInr}, peak, closing: close,
        dividends: {usd: divUsd, inr: divInr, withheldUsd: taxUsd}, sales: {usd: saleUsd, inr: saleInr}});
    }
    // the account itself (Table A2): whole account value, shares plus cash
    let apeak = {usd: 0, inr: 0, date: ''};
    for(const m of inYear){ const v = m.totalUsd + (m.cash || 0), inr = v * ttbr(rates, m.asOf).rate; if(inr > apeak.inr) apeak = {usd: v, inr, date: m.asOf}; }
    const decM = inYear.find(m => m.asOf === end), aclose = decM ? decM.totalUsd + (decM.cash || 0) : 0;
    const opened = (months.find(m => (m.h || []).length || m.cash > 0) || {}).asOf || (trades[0] || {}).date || '';
    const account = (months.find(m => m.account) || {}).account || '';
    const missing = [];
    for(let mo = 1; mo <= 12; mo++){ const k = `${Y}-${String(mo).padStart(2, '0')}`; if(!(src.usHist || {})[k] && (!opened || k >= opened.slice(0, 7))) missing.push(k); }
    return {year: +Y, rows, account: {broker: 'Alpaca Securities LLC', address: '12 E 49th Street, Floor 11, New York, NY', zip: '10017', country: 'United States of America', countryCode: '2', number: account, opened,
      peak: apeak, closing: {usd: aclose, inr: aclose * ttbr(rates, end).rate}}, missing, closingRate: ttbr(rates, end), complete: !!decM};
  }

  /* ---------- capital gains ---------- */
  const FY = d => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return m >= 4 ? y : y - 1; };   // FY starting year
  const fyLabel = y => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  // Funds: debt funds bought after 1 Apr 2023 are taxed at your slab whatever the holding period; funds investing
  // abroad (S&P 500, Nasdaq, global) are long-term after 24 months at 12.5% with no exemption; the rest are equity.
  function fundKind(name){
    const n = String(name).toLowerCase();
    if(/s&p|s & p|nasdaq|global|international|world|us equity|overseas|feeder|fof|fund of fund/.test(n)) return 'foreign';
    if(/liquid|overnight|ultra short|money market|debt|bond|gilt|duration|corporate|credit|banking (and|&) psu|floater|treasury|income/.test(n)) return 'debt';
    return 'equity';
  }
  // the rate and the long-term line for each kind, by sale date (rates changed on 23 Jul 2024)
  function rules(kind, sold){
    const newR = sold >= '2024-07-23';
    if(kind === 'equity') return {ltMonths: 12, st: newR ? 0.20 : 0.15, lt: newR ? 0.125 : 0.10, exempt: true, sec: ['111A', '112A']};
    if(kind === 'foreign' || kind === 'us') return {ltMonths: 24, st: 'slab', lt: newR ? 0.125 : 0.20, exempt: false, sec: ['slab', '112']};
    return {ltMonths: 0, st: 'slab', lt: 'slab', exempt: false, sec: ['slab', 'slab']};   // debt funds bought from Apr 2023
  }
  // one row per sale; each lot it used up is long- or short-term on its own
  // ovr: {'key|date': {cost (₹), date}} for the part of a sale whose purchase isn't in the history
  function gainsFromSales(sales, kind, nameOf, fxOf, ovr){
    const out = [];
    for(const s0 of sales){
      const o = ovr && ovr[s0.key + '|' + s0.date], s = o && s0.missing > 1e-6 ? {...s0, lots: s0.lots.concat([{date: o.date, qty: s0.missing, cost: o.cost, inr: true}]), missing: 0, entered: true} : s0;
      const k = typeof kind === 'function' ? kind(s) : kind, r = rules(k, s.date), soldQty = s.qty;
      let st = {qty: 0, cost: 0, proceeds: 0}, lt = {qty: 0, cost: 0, proceeds: 0};
      const sellFx = fxOf ? fxOf(s.date) : 1;
      for(const l of s.lots){
        // debt funds bought before April 2023 keep the old rule: long-term after 24 months at 12.5%
        const months = k === 'debt' && l.date < '2023-04-01' ? 24 : r.ltMonths;
        const isLt = months > 0 && addMonths(l.date, months) < s.date;
        const b = isLt ? lt : st, share = l.qty / soldQty;
        b.qty += l.qty; b.cost += l.cost * (fxOf && !l.inr ? fxOf(l.date) : 1); b.proceeds += s.proceeds * share * sellFx;
        if(isLt && k === 'debt') b.oldDebt = true;
      }
      const mp = s.proceeds * s.missing / soldQty * sellFx, missing = s.missing > 1e-6 && mp >= 10 ? {qty: s.missing, proceeds: mp} : null;   // crumbs under ₹10 are rounding
      out.push({date: s.date, key: s.key, qty: soldQty, name: nameOf(s), kind: k, st, lt, missing, entered: !!s.entered, rule: r});
    }
    return out;
  }
  // src: imported sources; rates: SBI TTBR for US; fy: starting year (2026 = FY 2026-27)
  function capitalGains(src, rates, fy, ovr){
    const inFy = d => FY(d) === fy;
    const gS = (src.gStocks && src.gStocks.trades) || [], gM = (src.gMF && src.gMF.trades) || [], uT = (src.usTrades && src.usTrades.trades) || [];
    const nm = {}; for(const t of gS) nm[t.isin] = t.name;
    const sS = I.simulate(gS, I.CORP).sales.filter(s => inFy(s.date));
    const sM = I.simulate(gM.map(t => ({...t, isin: t.name})), []).sales.filter(s => inFy(s.date));
    const sU = I.simulate(uT.map(t => ({...t, isin: t.symbol})), []).sales.filter(s => inFy(s.date));
    const fx = d => ttbr(rates, d).rate;
    const rows = [].concat(
      gainsFromSales(sS, 'equity', s => I.titleCase ? I.titleCase(nm[s.key] || s.key) : (nm[s.key] || s.key), null, ovr),
      gainsFromSales(sM, s => fundKind(s.key), s => s.key.replace(/\s+(Direct|Regular)\b.*$/i, ''), null, ovr),
      gainsFromSales(sU, 'us', s => s.key, fx, ovr)).sort((a, b) => a.date.localeCompare(b.date));
    const tot = {eqST: 0, eqLT: 0, slabST: 0, otherLT: 0, missing: 0};
    for(const r of rows){
      const g = b => b.proceeds - b.cost;
      if(r.kind === 'equity'){ tot.eqST += g(r.st); tot.eqLT += g(r.lt); }
      else { tot.slabST += g(r.st); if(r.rule.lt === 'slab' && !r.lt.oldDebt) tot.slabST += g(r.lt); else tot.otherLT += g(r.lt); }
      if(r.missing) tot.missing++;
    }
    const exemption = fy >= 2024 ? 125000 : 100000;
    return {fy, label: fyLabel(fy), rows, totals: tot, exemption, exemptLeft: Math.max(0, exemption - Math.max(0, tot.eqLT))};
  }
  // Long-term gains you could book tax-free this year: equity lots held over a year, with today's price.
  // holdings: today's holdings (with lots and value); returns lots by holding, best first.
  function harvest(holdings, today, room){
    const out = [];
    for(const h of holdings){
      if(!(h.qty > 0) || !h.value || !Array.isArray(h.lots) || !h.lots.length) continue;
      const kind = h.cls === 'in_stock' || h.cls === 'in_etf' ? 'equity' : h.cls === 'mf' ? fundKind(h.name) : null;
      if(kind !== 'equity') continue;
      const px = h.value / h.qty, elss = /elss|tax saver/i.test(h.name); let qty = 0, cost = 0;
      // over a year old (ELSS: out of its 3-year lock)
      for(const l of h.lots) if(addMonths(l.date, elss ? 36 : 12) < today){ qty += l.qty; cost += l.cost; }
      const gain = qty * px - cost;
      if(gain > 100) out.push({name: h.name, account: h.account, qty, cost, value: qty * px, gain, unit: h.cls === 'mf' ? 'units' : 'shares'});
    }
    out.sort((a, b) => b.gain - a.gain);
    let left = room; for(const o of out){ o.take = Math.max(0, Math.min(o.gain, left)); o.takeQty = o.gain > 0 ? o.qty * o.take / o.gain : 0; left -= o.take; }
    return out;
  }

  /* ---------- annualised return (XIRR) ---------- */
  // flows: [[date, amount]] (money in negative, money out positive), the last one being today's value
  function xirr(flows){
    flows = flows.filter(f => f[1] && isFinite(f[1])).sort((a, b) => a[0].localeCompare(b[0]));
    if(flows.length < 2 || !flows.some(f => f[1] < 0) || !flows.some(f => f[1] > 0)) return null;
    const t0 = flows[0][0], yrs = flows.map(f => days(t0, f[0]) / 365);
    if(yrs[yrs.length - 1] < 30 / 365) return null;
    const npv = r => flows.reduce((s, f, i) => s + f[1] / Math.pow(1 + r, yrs[i]), 0);
    let lo = -0.99, hi = 10;
    if(npv(lo) * npv(hi) > 0) return null;
    for(let i = 0; i < 200; i++){ const m = (lo + hi) / 2; if(npv(lo) * npv(m) <= 0) hi = m; else lo = m; }
    return (lo + hi) / 2;
  }

  // the financial years that have any sale, newest first, always including the current one
  function saleYears(src, today){
    const ds = [].concat(...['gStocks', 'gMF', 'usTrades'].map(k => ((src[k] && src[k].trades) || []).filter(t => t.side === 'sell').map(t => t.date)));
    return [...new Set(ds.map(FY).concat([FY(today)]))].sort((a, b) => b - a);
  }
  return {ttbr, scheduleFA, capitalGains, harvest, fundKind, rules, xirr, FY, fyLabel, saleYears};
})();
if(typeof module !== 'undefined') module.exports = TAX;
