/* ===== Money Map investments: growth over time (pure functions, no DOM) =====
   Rebuilds what you held on any past day by replaying your order histories (with splits, bonuses, mergers and
   demergers), then values it with that day's prices:
   - Indian shares and ETFs: NSE closing prices (as traded, so splits and bonuses line up with the replayed quantity)
   - mutual funds: that day's NAV; for a fund with no NAV history, the NAVs at which you bought and sold, joined up
   - US: month-end prices from the monthly statements plus the prices of your own trades, joined up, at that month's ₹/$
   Whatever the order histories can't explain (shares moved in from elsewhere, holdings added by hand) is counted
   from the earliest date known for it, in both value and invested, so it never shows up as a gain.
   The last point is always today's portfolio exactly. */
const GRO = (() => {
  const I = typeof IMP !== 'undefined' ? IMP : require('./invimport.js');
  const ymd = d => +String(d).slice(0, 10).replace(/-/g, '');
  const iso = n => { const s = String(n); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; };

  // series: ascending [[YYYYMMDD, price]]. Price on day d: the last one on or before d; before the first, the first.
  function priceOn(series, d){
    if(!series || !series.length) return null;
    const k = ymd(d); let lo = 0, hi = series.length - 1;
    if(k < series[0][0]) return series[0][1];
    while(lo < hi){ const m = (lo + hi + 1) >> 1; if(series[m][0] <= k) lo = m; else hi = m - 1; }
    return series[lo][1];
  }
  // Joined-up price: straight line between the known points around d (for prices only known on some days).
  function priceBetween(series, d){
    if(!series || !series.length) return null;
    const k = ymd(d);
    if(k <= series[0][0]) return series[0][1];
    if(k >= series[series.length - 1][0]) return series[series.length - 1][1];
    let i = 1; while(series[i][0] < k) i++;
    const [k0, p0] = series[i - 1], [k1, p1] = series[i];
    const t = (Date.UTC(+String(k).slice(0, 4), +String(k).slice(4, 6) - 1, +String(k).slice(6)) - Date.UTC(+String(k0).slice(0, 4), +String(k0).slice(4, 6) - 1, +String(k0).slice(6))) /
              Math.max(1, Date.UTC(+String(k1).slice(0, 4), +String(k1).slice(4, 6) - 1, +String(k1).slice(6)) - Date.UTC(+String(k0).slice(0, 4), +String(k0).slice(4, 6) - 1, +String(k0).slice(6)));
    return p0 + (p1 - p0) * t;
  }
  // Add a point to a price table, then keep it sorted with one price per day.
  function addPt(T, key, d, p){ if(!(p > 0) || !key) return; (T[key] = T[key] || []).push([ymd(d), p]); }
  function tidy(T){ for(const k in T){ const m = new Map(); for(const [d, p] of T[k].sort((a, b) => a[0] - b[0])) m.set(d, p); T[k] = [...m]; } return T; }

  // The dates the chart shows. range: '1w' | '1m' | '6m' | '1y' | 'all'; first: the earliest date with anything held.
  function datesFor(range, today, first){
    const t = new Date(today + 'T00:00:00Z'), out = [], D = n => { const x = new Date(t); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
    if(range === '1w' || range === '1m' || range === '6m'){ const n = range === '1w' ? 7 : range === '1m' ? 30 : 182; for(let i = n; i >= 1; i--) out.push(D(i)); }
    else if(range === '1y'){ for(let i = 52; i >= 1; i--) out.push(D(i * 7)); }
    else {
      const f = first && first < today ? new Date(first.slice(0, 7) + '-01T00:00:00Z') : new Date(t);
      for(let y = f.getUTCFullYear(), m = f.getUTCMonth(); ; m++){
        if(m === 12){ y++; m = 0; }
        const e = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
        if(e >= today) break; out.push(e);
      }
    }
    return (first ? out.filter(d => d >= first) : out).concat([today]);
  }

  const NICE = (() => { const o = new Set(); for(const a of [1, 2, 4, 5, 10]) for(const b of [1, 2, 1.5, 4 / 3, 1.25, 1.2, 1.1, 3, 4, 5]) if(a * b > 1) o.add(a * b); return [...o]; })();
  const snapRatio = r => { let best = 0, be = 0.15; for(const f of NICE){ const e = Math.abs(r / f - 1); if(e < be){ be = e; best = f; } } return best; };
  const dayBefore = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

  // Shares whose ISIN changed (a face-value split usually gets a new ISIN): find the day the new ISIN started trading
  // and the ratio from the two closing prices, and replay it like a merger into the new ISIN.
  function isinSwitches(trades, holdings, pin){
    const by = {};
    const seen = (isin, d) => { if(!isin || !/^INE/.test(isin)) return; const g = by[isin.slice(0, 9)] = by[isin.slice(0, 9)] || {}; if(!g[isin] || d < g[isin]) g[isin] = d; };
    for(const t of trades) seen(t.isin, t.date);
    for(const h of holdings) if(h.src === 'cas' && h.isin) seen(h.isin, '9999-12-31');
    const out = [];
    for(const g of Object.values(by)){
      const ids = Object.keys(g); if(ids.length < 2) continue;
      ids.sort((a, b) => ((pin[a] && pin[a][0] && iso(pin[a][0][0])) || g[a]).localeCompare((pin[b] && pin[b][0] && iso(pin[b][0][0])) || g[b]));
      for(let i = 1; i < ids.length; i++){
        const A = ids[i - 1], B = ids[i], sB = pin[B], sA = pin[A];
        if(!sB || !sB.length || !sA || !sA.length) continue;
        const day = iso(sB[0][0]), pa = priceOn(sA, dayBefore(day)), f = snapRatio(pa / sB[0][1]);
        if(f) out.push({type: 'merger', from: A, to: B, get: f, per: 1, record: day});
      }
    }
    return out;
  }

  /* src: the imported sources (cas, us, usHist, gStocks, gMF, usTrades); holdings: today's holdings (after prices);
     px: {in: {ISIN: series}, mf: {ISIN: series}, gold: ₹ per gram series}; dates: ascending, the last one is today.
     Returns {points: [{date, value, invested}], estimated: [names counted from an estimated date]}.
     The last point is today's totals. */
  function series(src, holdings, px, dates){
    px = px || {}; const pin = px.in || {}, pmf = px.mf || {};
    const today = dates[dates.length - 1], past = dates.slice(0, -1), all = past.concat(['9999-12-31']);
    const gS = (src.gStocks && src.gStocks.trades) || [], gM = (src.gMF && src.gMF.trades) || [], uT = (src.usTrades && src.usTrades.trades) || [];
    const fallback = (src.cas && src.cas.asOf) || today;

    // 1. replay the order histories (US cost in rupees at the month's rate)
    const events = I.CORP.concat(isinSwitches(gS, holdings, pin));
    const sS = I.simulate(gS, events, all).snaps;
    const sM = I.simulate(gM.map(t => ({...t, isin: 'F:' + t.name})), [], all).snaps;
    const sU = I.simulate(uT.map(t => ({...t, isin: 'U:' + t.symbol, amount: t.amount * I.fxFor(t.date)})), [], all).snaps;
    const known = Object.assign({}, sS[sS.length - 1], sM[sM.length - 1]);

    // 2. prices. Funds: NAV history by ISIN, or the NAVs of your own trades joined up. Bonus issues make old closes
    //    look high next to today's quantity, so for estimating dates prices are scaled to today's share count.
    const fundNames = [...new Set(gM.map(t => t.name))], fundIsin = {}, T = {};
    for(const t of gM) if(t.qty > 0) addPt(T, 'F:' + t.name, t.date, t.amount / t.qty);
    tidy(T);
    const priceOf = (k, d) => {
      if(k.startsWith('F:') || k.startsWith('I:')){ const s = fundIsin[k] && pmf[fundIsin[k]]; return s && s.length ? priceOn(s, d) : priceBetween(T[k], d); }
      return priceOn(pin[k], d);
    };
    const adjusted = (k, d) => { let p = priceOf(k, d); if(p == null) return null; for(const e of events) if(e.type === 'bonus' && e.isin === k && e.record > d) p /= 1 + e.get / e.per; return p; };

    // 3. what the orders don't explain
    const firstTrade = {}, lastTrade = {};
    const mark = (k, d) => { if(!firstTrade[k] || d < firstTrade[k]) firstTrade[k] = d; if(!lastTrade[k] || d > lastTrade[k]) lastTrade[k] = d; };
    for(const t of gS) mark(t.isin, t.date); for(const t of gM) mark('F:' + t.name, t.date);
    for(const e of events) if(e.type === 'merger' && firstTrade[e.from]) mark(e.to, e.record);
    const group = {}, extra = [], estimated = [];
    for(const h of holdings){
      if(h.src === 'us') continue;
      let k = null;
      if(h.src === 'cas' && h.cls !== 'mf' && h.isin) k = h.isin;
      else if(h.src === 'cas' && h.cls === 'mf'){ const n = I.matchFund(h.name, fundNames); k = n ? 'F:' + n : 'I:' + h.isin; fundIsin[k] = h.isin; }
      if(!k){
        // added by hand: from the day it was bought (or the date of its value). Gold follows the gold price.
        const from = h.bought || (h.asOf && h.asOf < today ? h.asOf : today), gs = h.cls === 'gold' && px.gold && px.gold.length ? px.gold : null;
        extra.push({fixed: true, from, value: h.value, cost: h.invested, gold: gs ? h.value / gs[gs.length - 1][1] : 0}); continue;
      }
      const g = group[k] || (group[k] = {qty: 0, cost: 0, name: h.name}); g.qty += h.qty; g.cost += h.invested;
    }
    for(const k in group){
      const r = known[k] || [0, 0], dq = group[k].qty - r[0], dc = group[k].cost - r[1];
      if(Math.abs(dq) <= Math.max(0.01, 0.001 * group[k].qty) && Math.abs(dc) < 5) continue;
      let from = firstTrade[k];
      if(dq < 0) from = lastTrade[k] || fallback;
      else if(!from){
        // bought outside the order histories: from the first day the price reached your average cost
        const avg = dc / dq; from = fallback;
        if(avg > 0) for(const d of past){ const p = adjusted(k, d); if(p != null && p >= avg){ from = d; break; } }
        estimated.push(group[k].name);
      }
      extra.push({key: k, from, qty: dq, cost: dc});
    }
    for(const k in known) if(!group[k]) extra.push({key: k, from: lastTrade[k] || fallback, qty: -known[k][0], cost: -known[k][1]});

    // 4. US: month-end values are exact from the statements; in between, your trades on their days plus the
    //    month's market move spread evenly. Before the first statement, at cost.
    const anchors = Object.values(src.usHist || {}).filter(m => m.asOf < today).map(m => [m.asOf, m.totalUsd]).sort((a, b) => a[0].localeCompare(b[0]));
    const usNow = holdings.filter(h => h.src === 'us').reduce((s, h) => s + (h.valueUsd || 0), 0);
    // the statements' dollar cost and the replayed trades can differ a little; spread that from the first US trade
    // so the invested line doesn't step on the last day
    const uLast = sU[sU.length - 1], usFirst = uT.reduce((a, t) => !a || t.date < a ? t.date : a, '');
    const usAdj = usFirst ? holdings.filter(h => h.src === 'us').reduce((s, h) => s + h.invested, 0) - Object.values(uLast).reduce((s, v) => s + v[1], 0) : 0;
    if(usNow > 0) anchors.push([today, usNow]);
    const flow = (a, b) => uT.reduce((s, t) => t.date > a && t.date <= b ? s + (t.side === 'buy' ? t.amount : -t.amount) : s, 0);
    const usUsd = d => {
      if(!anchors.length || d < anchors[0][0]) return flow('0000', d);
      let i = 0; while(i + 1 < anchors.length && anchors[i + 1][0] <= d) i++;
      const [a, va] = anchors[i]; if(i + 1 >= anchors.length || a === d) return va + flow(a, d);
      const [b, vb] = anchors[i + 1], days = x => Date.parse(x + 'T00:00:00Z') / 864e5;
      return va + flow(a, d) + (vb - va - flow(a, b)) * (days(d) - days(a)) / (days(b) - days(a));
    };

    // 5. value each past day
    const out = past.map((d, i) => {
      const H = Object.assign({}, sS[i], sM[i]); let value = 0, invested = 0;
      const add = (k, q, c) => { const p = priceOf(k, d); invested += c; value += p != null ? q * p : c; };
      for(const k in H) add(k, H[k][0], H[k][1]);
      for(const e of extra) if(e.from <= d){ if(e.fixed){ value += e.gold ? e.gold * priceOn(px.gold, d) : e.value; invested += e.cost; } else add(e.key, e.qty, e.cost); }
      for(const k in sU[i]) invested += sU[i][k][1];
      if(usFirst && d >= usFirst) invested += usAdj;
      value += Math.max(0, usUsd(d)) * I.fxFor(d);
      return {date: d, value: Math.max(0, Math.round(value)), invested: Math.max(0, Math.round(invested))};
    });
    out.push({date: today, value: Math.round(holdings.reduce((s, h) => s + h.value, 0)), invested: Math.round(holdings.reduce((s, h) => s + h.invested, 0))});
    return {points: out, estimated};
  }

  // Earliest date anything was held (for the "All" range).
  function firstDate(src, holdings){
    const ds = [...((src.gStocks && src.gStocks.trades) || []), ...((src.gMF && src.gMF.trades) || []), ...((src.usTrades && src.usTrades.trades) || [])].map(t => t.date);
    for(const h of holdings) if(h.src === 'manual' && (h.bought || h.asOf)) ds.push(h.bought || h.asOf);
    return ds.length ? ds.reduce((a, b) => a < b ? a : b) : null;
  }

  // mfapi.in {data: [{date: 'DD-MM-YYYY', nav: '12.3'}]} -> ascending series
  function fromMfapi(j){ return ((j && j.data) || []).map(r => { const m = String(r.date).match(/^(\d{2})-(\d{2})-(\d{4})$/); return m ? [+(m[3] + m[2] + m[1]), +r.nav] : null; }).filter(x => x && x[1] > 0).sort((a, b) => a[0] - b[0]); }

  return {priceOn, priceBetween, datesFor, series, isinSwitches, snapRatio, firstDate, fromMfapi, ymd, iso};
})();
if(typeof module !== 'undefined') module.exports = GRO;
