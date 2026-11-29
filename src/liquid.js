/* ===== Money Map: smart liquid money parking engine (pure functions, no DOM) =====
   Ranks Indian liquid parking instruments (high-yield savings accounts with progressive slabs,
   auto-sweep FDs, short FDs, RBI T-Bills, Overnight/Liquid/Ultra-Short/Money-Market/Arbitrage
   mutual funds) by effective post-tax annualised yield and liquidity fit. */
const LIQ = (() => {
  const HORIZONS = [
    {id: 'instant', label: 'Instant (UPI / today)', days: 30, desc: 'Emergency cash you may withdraw any minute'},
    {id: 'days', label: '1–2 days (T+1)', days: 45, desc: 'Short buffer where a 1-day transfer is fine'},
    {id: 'short', label: '1–3 months', days: 60, desc: 'Upcoming tax, travel or near-term bill'},
    {id: 'medium', label: '3–12 months', days: 180, desc: 'House down-payment buffer or idle cash'},
    {id: 'yearplus', label: '12+ months', days: 365, desc: 'Longer-term opportunity fund or reserve'},
  ];
  const HORIZON_MAP = Object.fromEntries(HORIZONS.map(h => [h.id, h]));

  const DICGC_LIMIT = 500000;
  const INSTANT_REDEEM_CAP = 50000;

  // Indicative Indian rates (verified baseline; editable in app and live-updated for MFs via AMFI feed).
  // Bank savings slabs are progressive: [[upperLimitINR, ratePct], ...].
  // Bank savings slabs are progressive: [[upperLimitINR, ratePct], ...] — each rate applies only to the slice in its slab.
  // Checked on 29 Nov 2026 against the banks' own rate pages (date each took effect in `asOf`). Rates change: re-check,
  // or add your own bank below the defaults in the app.
  const DEFAULT_INSTRUMENTS = [
    {
      id: 'idfc-savings', name: 'IDFC First Bank Savings', kind: 'savings', risk: 'bank',
      liquidity: 'instant', minDays: 0, verified: '2026-11', asOf: '2026-09-01',
      slabs: [[300000, 2.5], [2500000, 7.0], [50000000, 6.25], [Infinity, 5.0]],
      note: 'Monthly interest credit; 7% applies only to the slice between ₹3L and ₹25L (rates from 1 Sep 2026).',
    },
    {
      id: 'au-savings', name: 'AU Small Finance Bank Savings', kind: 'savings', risk: 'bank',
      liquidity: 'instant', minDays: 0, verified: '2026-11', asOf: '2026-10-01',
      slabs: [[300000, 2.5], [500000, 2.75], [1000000, 3.5], [Infinity, 6.5]],
      note: 'Monthly interest credit; 6.5% only on the slice above ₹10L (rates from 1 Oct 2026). Small Finance Bank: stay ≤ ₹5L per bank for DICGC cover.',
    },
    {
      id: 'equitas-savings', name: 'Equitas SFB Savings', kind: 'savings', risk: 'bank',
      liquidity: 'instant', minDays: 0, verified: '2026-11', asOf: '2025-11-03',
      slabs: [[500000, 2.75], [1000000, 3.5], [250000000, 6.5], [Infinity, 7.0]],
      note: 'Quarterly interest credit; 6.5% only on the slice above ₹10L. Stay ≤ ₹5L per bank for DICGC insurance.',
    },
    {
      id: 'indusind-savings', name: 'IndusInd Bank Savings', kind: 'savings', risk: 'bank',
      liquidity: 'instant', minDays: 0, verified: '2026-11', asOf: '2026-03-01',
      slabs: [[100000, 2.5], [2500000, 3.0], [Infinity, 4.0]],
      note: 'Tiered rates from 1 Mar 2026: 2.5% to ₹1L, 3% to ₹25L, 4% above.',
    },
    {
      id: 'bigbank-savings', name: 'HDFC / SBI Regular Savings', kind: 'savings', risk: 'bank',
      liquidity: 'instant', minDays: 0, verified: '2026-11', asOf: '2025-06-24',
      slabs: [[Infinity, 2.5]],
      note: 'Flat 2.5% on all balances; consider enabling Auto-Sweep FD on idle cash.',
    },
    {
      id: 'autosweep-fd', name: 'Auto-Sweep / Sweep-in FD (Private/PSU)', kind: 'fd', risk: 'bank',
      liquidity: 'instant', minDays: 7, threshold: 25000, rate: 5.75, verified: 'estimate',
      note: 'Estimate: swept money earns the FD rate for the time it stays, less any early-break cut, so short stays earn well below the 1-year FD rate. Check your bank\'s sweep terms.',
    },
    {
      id: 'sfb-short-fd', name: 'Small Finance Bank Short FD (91–180d)', kind: 'fd', risk: 'bank',
      liquidity: 'days', minDays: 91, earlyPenalty: 1.0, rate: 6.25, verified: '2026-11',
      note: 'Small finance banks pay about 4.75–6.5% for 91–180 days (Equitas 5.25%); breaking early usually cuts interest by ~1%.',
    },
    {
      id: 'tbill-91', name: 'RBI 91-Day Treasury Bill (Sovereign)', kind: 'tbill', risk: 'bank',
      liquidity: 'short', minDays: 91, rate: 5.88, verified: '2026-11', asOf: '2026-11-25',
      note: 'Zero default risk (Govt of India) via RBI Retail Direct or broker; hold 91 days. Cut-off yield 5.88% at the 25 Nov 2026 auction.',
    },
    {
      id: 'tbill-364', name: 'RBI 364-Day Treasury Bill (Sovereign)', kind: 'tbill', risk: 'bank',
      liquidity: 'yearplus', minDays: 364, rate: 6.64, verified: '2026-11', asOf: '2026-11-25',
      note: 'Sovereign guarantee locked for 1 year; taxed at slab rate on maturity. Cut-off yield 6.64% at the 25 Nov 2026 auction.',
    },
  ];

  // Category medians of Direct Growth funds from the AMFI feed of 29 Nov 2026 (annualised %).
  const BASELINE_FUNDS = [
    {cat: 'overnight', name: 'Overnight Fund (Direct Growth benchmark)', r1m: 5.72, r3m: 5.42, r6m: 5.33, r1y: 5.28, indicative: true},
    {cat: 'liquid', name: 'Liquid Fund (Direct Growth benchmark)', r1m: 7.07, r3m: 6.23, r6m: 6.60, r1y: 6.53, indicative: true},
    {cat: 'ultrashort', name: 'Ultra Short Duration Fund (Direct Growth benchmark)', r1m: 7.18, r3m: 5.41, r6m: 6.96, r1y: 6.09, indicative: true},
    {cat: 'moneymarket', name: 'Money Market Fund (Direct Growth benchmark)', r1m: 7.44, r3m: 5.99, r6m: 7.51, r1y: 6.41, indicative: true},
    {cat: 'arbitrage', name: 'Arbitrage Fund (Direct Growth benchmark)', r1m: 8.68, r3m: 6.80, r6m: 7.64, r1y: 6.59, indicative: true},
  ];

  const MF_PROFILES = {
    overnight: {
      id: 'mf-overnight', title: 'Overnight Mutual Fund (Direct)', kind: 'mf_debt', risk: 'debt',
      liquidity: 'days', minDays: 1, exitLoadDays: 0, exitLoadPct: 0,
      note: 'Invests in 1-day repo/TREPS; near-zero rate or credit risk, T+1 redemption.',
    },
    liquid: {
      id: 'mf-liquid', title: 'Liquid Mutual Fund (Direct)', kind: 'mf_debt', risk: 'debt',
      liquidity: 'instant_cap', minDays: 7, exitLoadDays: 6, exitLoadPct: 0.007,
      note: 'Instant redemption up to ₹50,000/day per AMC; T+1 for larger amounts; tiny exit load days 1–6.',
    },
    ultrashort: {
      id: 'mf-ultrashort', title: 'Ultra-Short Duration Fund (Direct)', kind: 'mf_debt', risk: 'debt',
      liquidity: 'short', minDays: 30, exitLoadDays: 0, exitLoadPct: 0,
      note: '3–6 month Macaulay duration; higher yield than liquid funds, T+1 redemption.',
    },
    moneymarket: {
      id: 'mf-moneymarket', title: 'Money Market Fund (Direct)', kind: 'mf_debt', risk: 'debt',
      liquidity: 'short', minDays: 60, exitLoadDays: 0, exitLoadPct: 0,
      note: 'T-bills, CPs & CDs up to 1 year; suited for 2–12 month parking, T+1 redemption.',
    },
    arbitrage: {
      id: 'mf-arbitrage', title: 'Arbitrage Mutual Fund (Direct)', kind: 'mf_equity', risk: 'arbitrage',
      liquidity: 'medium', minDays: 30, exitLoadDays: 30, exitLoadPct: 0.25,
      note: 'Equity taxation (20% STCG <1y, 12.5% LTCG >1y); typical 0.25% exit load before 30 days.',
    },
  };

  /** Compute effective blended annual interest rate (%) across progressive savings slabs. */
  function blendedSavingsRate(slabs, amount){
    if(!(amount > 0) || !Array.isArray(slabs) || !slabs.length) return 0;
    const sorted = slabs.slice().sort((a, b) => a[0] - b[0]);
    let prev = 0, interest = 0;
    for(const [cap, rate] of sorted){
      const hi = cap == null || !isFinite(cap) ? Infinity : cap;
      if(amount <= prev) break;
      const slice = Math.min(amount, hi) - prev;
      if(slice > 0) interest += slice * (rate / 100);
      prev = hi;
    }
    return +(interest / amount * 100).toFixed(3);
  }

  /** Pick the best representative rate for an MF category from live (or fallback) funds. */
  function pickCategoryFunds(liveFunds, cat, horizonId){
    const src = (liveFunds && liveFunds.length ? liveFunds : BASELINE_FUNDS).filter(f => f.cat === cat);
    if(!src.length) return {rate: 0, top: [], live: false};
    const key = horizonId === 'yearplus' ? 'r1y' : horizonId === 'medium' ? 'r6m' : 'r3m';
    const score = f => {
      for(const k of [key, 'r3m', 'r6m', 'r1y', 'r1m']) if(typeof f[k] === 'number' && isFinite(f[k])) return f[k];
      return 0;
    };
    const sorted = src.slice().sort((a, b) => score(b) - score(a));
    // Use median of top 5 (or top 1 if fewer) so one outlier fund doesn't skew category comparison
    const top5 = sorted.slice(0, Math.min(5, sorted.length));
    const vals = top5.map(score).sort((a, b) => a - b);
    const rate = vals.length ? vals[Math.floor(vals.length / 2)] : 0;
    return {rate: +rate.toFixed(2), top: sorted.slice(0, 8), live: sorted.some(f => !f.indicative)};
  }

  function effectiveTaxRate(slab, includeCess){
    const s = Math.max(0, Number(slab) || 0);
    return includeCess && s > 0 ? s * 1.04 : s;
  }

  function liquidityFit(inst, horizonId, amount){
    const h = HORIZON_MAP[horizonId] || HORIZONS[2];
    if(horizonId === 'instant'){
      if(inst.liquidity === 'instant') return {ok: true, fit: 'best', tag: 'Instant UPI / debit'};
      if(inst.liquidity === 'instant_cap'){
        return amount <= INSTANT_REDEEM_CAP
          ? {ok: true, fit: 'best', tag: 'Instant up to ₹50k/day'}
          : {ok: true, fit: 'good', tag: '₹50k/AMC instant · rest T+1'};
      }
      return {ok: false, fit: 'exclude', tag: `Needs ${inst.minDays >= 30 ? Math.round(inst.minDays / 30) + 'm+' : 'T+1'}`};
    }
    if(horizonId === 'days'){
      if(inst.liquidity === 'instant' || inst.liquidity === 'instant_cap' || inst.liquidity === 'days'){
        if(inst.kind === 'fd' && inst.earlyPenalty) return {ok: true, fit: 'caution', tag: `${inst.earlyPenalty}% early-break penalty`};
        return {ok: true, fit: 'best', tag: inst.liquidity === 'instant' ? 'Instant' : 'T+1'};
      }
      return {ok: false, fit: 'exclude', tag: `Best for ${inst.minDays}+ days`};
    }
    // For short (60d), medium (180d), yearplus (365d)
    if(inst.kind === 'tbill' && h.days < inst.minDays) return {ok: false, fit: 'exclude', tag: `Locked ${inst.minDays} days`};
    if(inst.kind === 'fd' && inst.earlyPenalty && h.days < inst.minDays) return {ok: true, fit: 'caution', tag: `${inst.earlyPenalty}% early-break penalty`};
    if(inst.kind === 'mf_equity' && h.days < 90) return {ok: true, fit: 'caution', tag: 'Short-term NAV wiggle / 30d exit load'};
    return {ok: true, fit: 'best', tag: inst.liquidity === 'instant' ? 'Instant' : inst.liquidity === 'instant_cap' ? '₹50k instant / T+1' : inst.minDays >= 91 ? `${inst.minDays}d term` : 'T+1'};
  }

  /** Evaluate and rank all liquid parking options for given user preferences. */
  function evaluate(opts = {}){
    const amount = Math.max(1000, Number(opts.amount) || 200000);
    const horizon = HORIZON_MAP[opts.horizon] ? opts.horizon : 'short';
    const hDays = HORIZON_MAP[horizon].days;
    const taxSlab = Number(opts.taxSlab != null ? opts.taxSlab : 0.30);
    const regime = opts.regime === 'old' ? 'old' : 'new';
    const senior = !!opts.senior;
    const includeCess = opts.cess !== false;
    const ltcgExempt = opts.ltcgExempt !== false; // assume ₹1.25L equity LTCG exemption available unless unchecked
    const riskMax = ['bank', 'debt', 'arbitrage'].includes(opts.riskMax) ? opts.riskMax : 'arbitrage';
    const riskLevel = {bank: 1, debt: 2, arbitrage: 3};
    const effSlab = effectiveTaxRate(taxSlab, includeCess);

    const custom = Array.isArray(opts.custom) ? opts.custom : [];
    const baseList = DEFAULT_INSTRUMENTS.concat(custom).map(inst => ({...inst}));

    // Build MF category candidates from live AMFI feed (or baseline fallback)
    const mfGroups = {};
    for(const cat of Object.keys(MF_PROFILES)){
      const prof = MF_PROFILES[cat];
      const picked = pickCategoryFunds(opts.liveFunds, cat, horizon);
      mfGroups[cat] = picked;
      baseList.push({
        ...prof,
        cat,
        name: prof.title,
        rate: picked.rate,
        live: picked.live,
        topFunds: picked.top,
        verified: opts.liveAsOf || 'baseline',
      });
    }

    const rows = [];
    for(const inst of baseList){
      if((riskLevel[inst.risk] || 3) > riskLevel[riskMax]) continue;
      const fit = liquidityFit(inst, horizon, amount);
      if(!fit.ok) continue;

      let grossRate = inst.kind === 'savings'
        ? blendedSavingsRate(inst.slabs, amount)
        : Number(inst.rate || 0);

      // Account for Auto-Sweep threshold (idle portion below threshold earns the 2.5% savings rate)
      if(inst.threshold && amount > inst.threshold){
        const swept = amount - inst.threshold;
        grossRate = +(((inst.threshold * 2.5) + (swept * grossRate)) / amount).toFixed(3);
      } else if(inst.threshold && amount <= inst.threshold){
        grossRate = 2.5;
      }

      // Early break / exit load adjustment over the chosen horizon
      let penaltyPct = 0;
      if(inst.earlyPenalty && hDays < inst.minDays) penaltyPct = inst.earlyPenalty;
      const effectiveGross = Math.max(0, grossRate - penaltyPct);
      const grossYear = amount * (effectiveGross / 100);
      const exitLoadOneTime = (inst.exitLoadDays && hDays <= inst.exitLoadDays) ? amount * ((inst.exitLoadPct || 0) / 100) : 0;
      const grossHorizon = Math.max(0, grossYear * (hDays / 365) - exitLoadOneTime);

      // Tax calculation
      let taxYear = 0, taxNote = '';
      if(inst.kind === 'savings'){
        const exempt = regime === 'old' ? (senior ? 50000 : 10000) : 0;
        taxYear = Math.max(0, grossYear - exempt) * effSlab;
        taxNote = exempt ? `Slab rate after ₹${exempt.toLocaleString('en-IN')} ${senior ? '80TTB' : '80TTA'} exemption` : 'Taxed at slab rate (New regime: no 80TTA)';
      } else if(inst.kind === 'fd'){
        const exempt = (regime === 'old' && senior) ? 50000 : 0;
        taxYear = Math.max(0, grossYear - exempt) * effSlab;
        taxNote = exempt ? 'Slab rate after ₹50k 80TTB senior exemption' : 'Taxed at slab rate (no 80TTA on FDs)';
      } else if(inst.kind === 'tbill' || inst.kind === 'mf_debt'){
        taxYear = grossYear * effSlab;
        taxNote = inst.kind === 'mf_debt' ? 'Taxed at slab rate on redemption (tax deferred while held)' : 'Taxed at slab rate';
      } else if(inst.kind === 'mf_equity'){
        const eqRate = hDays >= 365
          ? (ltcgExempt ? 0 : effectiveTaxRate(0.125, includeCess))
          : effectiveTaxRate(0.20, includeCess);
        taxYear = grossYear * eqRate;
        taxNote = hDays >= 365
          ? (ltcgExempt ? '12.5% LTCG (0% within ₹1.25L annual equity exemption)' : '12.5% LTCG (+ cess)')
          : '20% equity STCG (+ cess) — beats 30% slab';
      }

      const netYear = Math.max(0, grossYear - taxYear);
      const netHorizon = Math.max(0, grossHorizon - taxYear * (hDays / 365));
      const netRate = +((netHorizon / amount) * (365 / hDays) * 100).toFixed(2);
      const dicgcWarn = (inst.kind === 'savings' || inst.kind === 'fd') && amount > DICGC_LIMIT;

      rows.push({
        id: inst.id,
        name: inst.name,
        kind: inst.kind,
        cat: inst.cat || null,
        risk: inst.risk,
        grossRate: +effectiveGross.toFixed(2),
        netRate,
        grossHorizon: Math.round(grossHorizon),
        netHorizon: Math.round(netHorizon),
        netYear: Math.round(netYear),
        taxYear: Math.round(taxYear),
        taxNote,
        fit: fit.fit,
        liquidityTag: fit.tag,
        dicgcWarn,
        live: !!inst.live,
        verified: inst.verified,
        note: inst.note || '',
        topFunds: inst.topFunds || [],
      });
    }

    // Sort: best-fit highest post-tax yield first, caution entries slightly penalized vs clean fits
    const fitRank = {best: 0, good: 1, caution: 2};
    rows.sort((a, b) => (fitRank[a.fit] - fitRank[b.fit]) || (b.netRate - a.netRate) || (b.grossRate - a.grossRate));

    const best = rows[0] || null;
    const tips = [];
    if(best){
      if(best.dicgcWarn) tips.push(`Split across banks (max ₹5,00,000 each) if parking in bank deposits so every rupee stays DICGC-insured.`);
      if(horizon === 'instant' && amount > INSTANT_REDEEM_CAP && rows.some(r => r.cat === 'liquid')){
        tips.push(`Liquid funds cap instant redemption at ₹50,000/day per AMC — keep ₹50k–₹1L in instant Savings/Auto-Sweep and park the rest in a Liquid Fund.`);
      }
      if(best.kind === 'mf_equity' && taxSlab >= 0.20){
        tips.push(`At your ${Math.round(taxSlab * 100)}% tax bracket, equity taxation (20% STCG / 12.5% LTCG) lets Arbitrage beat higher-yielding FDs and Liquid Funds post-tax.`);
      }
      const bigBank = rows.find(r => r.id === 'bigbank-savings');
      if(bigBank && best.id !== bigBank.id){
        const extra = best.netHorizon - bigBank.netHorizon;
        if(extra > 100) tips.push(`Moving ${formatInr(amount)} out of a 2.5% regular savings account earns about ${formatInr(extra)} extra after tax over this horizon.`);
      }
    }

    return {
      amount, horizon, taxSlab, effSlab: +effSlab.toFixed(4),
      ranked: rows, best, tips, mfGroups,
    };
  }

  function formatInr(n){ return '₹' + Math.round(n).toLocaleString('en-IN'); }

  return {HORIZONS, DEFAULT_INSTRUMENTS, BASELINE_FUNDS, MF_PROFILES, DICGC_LIMIT, INSTANT_REDEEM_CAP, blendedSavingsRate, pickCategoryFunds, effectiveTaxRate, evaluate};
})();
if(typeof module !== 'undefined') module.exports = LIQ;
