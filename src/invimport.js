/* ===== Money Map investments: reading statements (pure functions, no DOM) =====
   Holdings come from one statement per source, cost and dates from order histories:
   - CDSL CAS (PDF): everything in your demat accounts and mutual fund folios, with values
   - Groww stocks / mutual funds order history (Excel): what you paid and when
   - INDmoney US monthly statement (PDF): US holdings with value and dollar cost
   - INDmoney US trades report (Excel): when each dollar was invested, for the rupee cost */
const IMP = (() => {
  // Monthly average ₹ per US dollar (RBI / market averages, rounded). Used only to turn dollar cost and value into rupees.
  const FX = {
    '2022-01': 74.4, '2022-02': 75.0, '2022-03': 76.24, '2022-04': 76.2, '2022-05': 77.3, '2022-06': 78.07, '2022-07': 79.6, '2022-08': 79.6, '2022-09': 80.23, '2022-10': 82.34, '2022-11': 81.8, '2022-12': 82.46,
    '2023-01': 81.9, '2023-02': 82.48, '2023-03': 82.3, '2023-04': 82.0, '2023-05': 82.3, '2023-06': 82.2, '2023-07': 82.15, '2023-08': 82.8, '2023-09': 83.0, '2023-10': 83.2, '2023-11': 83.3, '2023-12': 83.3,
    '2024-01': 83.1, '2024-02': 83.0, '2024-03': 83.0, '2024-04': 83.4, '2024-05': 83.4, '2024-06': 83.5, '2024-07': 83.59, '2024-08': 83.9, '2024-09': 83.8, '2024-10': 84.0, '2024-11': 84.36, '2024-12': 84.99,
    '2025-01': 86.3, '2025-02': 87.0, '2025-03': 86.6, '2025-04': 85.6, '2025-05': 85.2, '2025-06': 85.9, '2025-07': 86.11, '2025-08': 87.5, '2025-09': 88.32, '2025-10': 88.37, '2025-11': 88.7, '2025-12': 90.0,
    '2026-01': 90.88, '2026-02': 90.77, '2026-03': 92.87, '2026-04': 93.52, '2026-05': 95.55, '2026-06': 94.93, '2026-07': 95.83, '2026-08': 95.45, '2026-09': 95.47, '2026-10': 95.53, '2026-11': 94.26,
  };
  const FX_KEYS = Object.keys(FX).sort();
  function fxFor(ym){ ym = String(ym || '').slice(0, 7); if(FX[ym]) return FX[ym]; return ym < FX_KEYS[0] ? FX[FX_KEYS[0]] : FX[FX_KEYS[FX_KEYS.length - 1]]; }

  // Company events that change what you hold without an order: bonuses, demergers, mergers.
  // record = record date (shares bought before it count); demerger costShare = part of the parent's cost that moves to the new company.
  const CORP = [
    {type: 'merger', from: 'INE001A01036', to: 'INE040A01034', record: '2023-07-13', get: 42, per: 25},                       // HDFC Ltd → HDFC Bank
    {type: 'demerger', from: 'INE154A01025', to: 'INE379A01028', record: '2025-01-06', get: 1, per: 10, costShare: 0.1351},     // ITC → ITC Hotels
    {type: 'bonus', isin: 'INE040A01034', record: '2025-08-27', get: 1, per: 1},                                                 // HDFC Bank
    {type: 'bonus', isin: 'INE127D01025', record: '2025-11-26', get: 1, per: 1},                                                 // HDFC AMC
    {type: 'demerger', from: 'INE030A01027', to: 'INE2KCE01013', record: '2025-12-05', get: 1, per: 1, costShare: 0.0191},      // HUL → Kwality Wall's
    {type: 'bonus', isin: 'INE491A01021', record: '2026-06-12', get: 1, per: 3},                                                 // City Union Bank
  ];
  const MERGERS = Object.fromEntries(CORP.filter(e => e.type === 'merger').map(e => [e.from, {to: e.to, ratio: e.get / e.per}]));

  const ISIN = /^IN[EF][A-Z0-9]{9}$/;
  const num = v => { if(typeof v === 'number') return v; const s = String(v == null ? '' : v).replace(/[₹$`,\s]/g, ''); if(!s || s === '--') return 0; const n = parseFloat(s); return isFinite(n) ? n : 0; };
  const MON = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12};
  const pad = n => String(n).padStart(2, '0');
  function day(v){
    if(v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    const s = String(v || '').trim(); let m;
    if((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
    if((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/))) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
    if((m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s-,]+(\d{4})/)) && MON[m[2].toLowerCase()]) return `${m[3]}-${pad(MON[m[2].toLowerCase()])}-${pad(m[1])}`;
    return '';
  }
  const usDay = s => { const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${pad(m[1])}-${pad(m[2])}` : day(s); };
  const monthEnd = (y, mo) => { const d = new Date(Date.UTC(y, mo, 0)); return `${y}-${pad(mo)}-${pad(d.getUTCDate())}`; };

  const SMALL = new Set(['of', 'and', 'the', 'for', 'in', 'on', 'to']);
  const KEEP_UP = new Set(['HDFC', 'ICICI', 'IDFC', 'INOX', 'BEES', 'ELSS', 'ETF', 'SBI', 'ITC', 'TCS', 'AMC', 'PVR', 'CAMS', 'MF', 'IT', 'S&P', 'LIC', 'NTPC', 'ONGC', 'BSE', 'NSE', 'UTI', 'DSP', 'HUL', 'L&T', 'MRF', 'IRCTC', 'US', 'USA', 'ADR', 'AI', 'TSMC']);
  function titleCase(s){
    return String(s).toLowerCase().split(/\s+/).filter(Boolean).map((w, i) => {
      const up = w.toUpperCase();
      if(KEEP_UP.has(up)) return up;
      if(i > 0 && SMALL.has(w)) return w;
      return w.replace(/^([a-z])/, c => c.toUpperCase()).replace(/([\-(&\/])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    }).join(' ');
  }
  // "HDFC BANK LIMITED#NEW EQUITY SHARES WITH FACE VALUE…" → "HDFC Bank"; "NAVI AMC LIMITED#NAVI MF-NAVI NIFTY 50 INDEX FUND-DIRECT-GROWTH" → "Navi Nifty 50 Index Fund"
  function cleanFundName(s){
    return titleCase(String(s).replace(/\bS\s+and\s+P\b/i, 'S&P').replace(/[-–]/g, ' ').replace(/\b(direct|plan|growth|option|regular|dir|gr)\b/gi, ' ').replace(/\s{2,}/g, ' ').trim());
  }
  function cleanCasName(raw, isFund){
    let s = String(raw).replace(/\s+/g, ' ').trim();
    if(isFund){
      const i = s.search(/\bMF\s*-\s*/i);
      if(i >= 0) s = s.slice(i).replace(/^MF\s*-\s*/i, '');
      else if(s.includes('#')) s = s.split('#').slice(1).join(' ');
      return cleanFundName(s);
    }
    s = s.split('#')[0].split(/\s[-–]\s?(?:NEW\s)?EQUITY\b|-EQUITY\b|\s(?:NEW\s)?EQUITY SHARES?\b/i)[0];
    s = s.replace(/\b(LIMITED|LTD\.?)\s*$/i, '').trim();
    return titleCase(s);
  }
  function cleanUsName(raw){
    let s = String(raw).replace(/\s+/g, ' ').trim();
    s = s.replace(/\b(COM|SHS|SPONSORED ADS|SPONSORED ADR|SUB VTG( B)?|CAP STK|ORD|NEW)\b/gi, ' ').replace(/\bCL(ASS)? [A-C]\b/gi, ' ');
    s = s.replace(/\b(INC|INCORPORATED|CORP|CORPORATION|CO|PLC|LTD|HLDGS|S A|N V|IRELAND|INTL)\b\.?/gi, ' ').replace(/[\s&]+$/, '').replace(/\s{2,}/g, ' ').trim();
    return titleCase(s) || titleCase(raw);
  }
  const BENIGN = new Set(['capital', 'india', 'asset', 'management', 'company', 'scheme', 'series', 'oswal', 'aditya', 'birla', 'sun', 'life']);
  const ALIAS = {pru: 'prudential', whitoak: 'whiteoak', sp: 's&p'};
  const tokens = s => new Set(String(s).toLowerCase().replace(/s\s*(?:&|and)\s*p\b/g, ' s&p ').replace(/[^a-z0-9&]+/g, ' ').split(' ').map(w => ALIAS[w] || w).filter(w => w && w !== '&' && !/^(fund|direct|growth|plan|option|the|mf|index|regular|dir|gr|ltd|limited|amc|of|and)$/.test(w)));
  // share of words in common (Jaccard); names that differ in any number (Nifty 50 vs Nifty Next 50 vs Nifty 100) never match
  function similarity(a, b){
    const A = tokens(a), B = tokens(b); if(!A.size || !B.size) return 0;
    const nums = X => [...X].filter(w => /\d/.test(w)).sort().join(',');
    if(nums(A) !== nums(B)) return 0;
    // any other differing word (Next, Bank, Mid…) means a different fund; only filler words may differ
    for(const w of A) if(!B.has(w) && !BENIGN.has(w)) return 0;
    for(const w of B) if(!A.has(w) && !BENIGN.has(w)) return 0;
    let n = 0; for(const w of A) if(B.has(w)) n++;
    return n / (A.size + B.size - n);
  }

  /* ---------- spreadsheets ---------- */
  function headerAt(rows, need){
    for(let i = 0; i < Math.min(rows.length, 40); i++){
      const r = (rows[i] || []).map(c => String(c == null ? '' : c).trim().toLowerCase());
      if(need.every(n => r.some(c => c === n || c.includes(n)))) return {i, col: n => r.findIndex(c => c === n) >= 0 ? r.findIndex(c => c === n) : r.findIndex(c => c.includes(n))};
    }
    return null;
  }
  function detectSheet(rows){
    if(headerAt(rows, ['stock name', 'isin', 'type', 'quantity', 'execution date'])) return 'groww-stocks';
    if(headerAt(rows, ['scheme name', 'transaction type', 'units', 'nav', 'amount'])) return 'groww-mf';
    if(headerAt(rows, ['trade date', 'ticker', 'side', 'quantity'])) return 'us-trades';
    return null;
  }
  function parseGrowwStocks(rows){
    const h = headerAt(rows, ['stock name', 'isin', 'type', 'quantity', 'execution date']); if(!h) return [];
    const c = {name: h.col('stock name'), sym: h.col('symbol'), isin: h.col('isin'), type: h.col('type'), qty: h.col('quantity'), value: h.col('value'), date: h.col('execution date'), status: h.col('status')};
    const out = [];
    for(const r of rows.slice(h.i + 1)){
      if(!r) continue;
      const isin = String(r[c.isin] || '').trim().toUpperCase(); if(!ISIN.test(isin)) continue;
      if(c.status >= 0 && !/exec|complete|success/i.test(String(r[c.status] || ''))) continue;
      const side = /sell/i.test(String(r[c.type])) ? 'sell' : /buy/i.test(String(r[c.type])) ? 'buy' : null; if(!side) continue;
      out.push({isin, symbol: String(r[c.sym] || '').trim(), name: String(r[c.name] || '').trim(), side, qty: num(r[c.qty]), amount: num(r[c.value]), date: day(r[c.date])});
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  function parseGrowwMF(rows){
    const h = headerAt(rows, ['scheme name', 'transaction type', 'units', 'nav', 'amount']); if(!h) return [];
    const c = {name: h.col('scheme name'), type: h.col('transaction type'), units: h.col('units'), nav: h.col('nav'), amt: h.col('amount'), date: h.col('date')};
    const out = [];
    for(const r of rows.slice(h.i + 1)){
      if(!r || !r[c.name]) continue;
      const t = String(r[c.type] || '').toUpperCase();
      const side = /REDEEM|REDEMPTION|SELL|SWITCH.?OUT|SWP/.test(t) ? 'sell' : /PURCHASE|BUY|SIP|SWITCH.?IN|STP/.test(t) ? 'buy' : null; if(!side) continue;
      const d = day(r[c.date]); if(!d) continue;
      out.push({name: String(r[c.name]).trim(), side, qty: num(r[c.units]), amount: num(r[c.amt]), date: d});
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  function parseUsTrades(rows){
    const h = headerAt(rows, ['trade date', 'ticker', 'side', 'quantity']); if(!h) return [];
    const c = {date: h.col('trade date'), sym: h.col('ticker'), side: h.col('side'), qty: h.col('quantity'), amt: h.col('amount'), status: h.col('status')};
    const out = [];
    for(const r of rows.slice(h.i + 1)){
      if(!r || !r[c.sym]) continue;
      if(c.status >= 0 && r[c.status] && !/fill|exec|complete/i.test(String(r[c.status]))) continue;
      const side = /sell/i.test(String(r[c.side])) ? 'sell' : /buy/i.test(String(r[c.side])) ? 'buy' : null; if(!side) continue;
      const d = day(r[c.date]); if(!d) continue;
      out.push({symbol: String(r[c.sym]).trim().toUpperCase(), side, qty: num(r[c.qty]), amount: Math.abs(num(r[c.amt])), date: d});
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  /* ---------- PDFs (lines of {p, y, items:[{x, str}]}) ---------- */
  const textOf = l => l.items.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
  const DEVANAGARI = /[ऀ-ॿ�]/;
  function detectPdf(lines){
    const all = lines.slice(0, 160).map(textOf).join('\n');
    if(/CONSOLIDATED ACCOUNT STATEMENT/i.test(all) && /CDSL|Central Depository/i.test(all)) return 'cas';
    if(/CONSOLIDATED ACCOUNT STATEMENT/i.test(all) && /NSDL|National Securities Depository/i.test(all)) return 'cas-nsdl';
    if(/Monthly Statement/i.test(all) && /INDMONEY|Alpaca|DriveWealth/i.test(all) && /Holdings/i.test(lines.map(textOf).join(' '))) return 'us-statement';
    return null;
  }
  const letters = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  function isSubseq(needle, hay){ let j = 0; for(let i = 0; i < hay.length && j < needle.length; i++) if(hay[i] === needle[j]) j++; return j === needle.length; }
  function accountLabel(dp){
    const u = String(dp).toUpperCase();
    if(/GROWW|NEXTBILLION/.test(u)) return 'Groww';
    if(/INDSTOCKS|INDMONEY|FINZOOM/.test(u)) return 'INDstocks';
    if(/5PAISA/.test(u)) return '5paisa';
    if(/ZERODHA/.test(u)) return 'Zerodha';
    if(/UPSTOX|RKSV/.test(u)) return 'Upstox';
    if(/ANGEL/.test(u)) return 'Angel One';
    return titleCase(u.replace(/\b(PRIVATE|PVT|LIMITED|LTD|SECURITIES|BROKING|INVEST|TECH|CAPITAL)\b\.?/g, ' ').replace(/\s+/g, ' ').trim()) || 'Demat';
  }
  // attach each name-only line to the nearest holding row on the same page (names are printed centred on their row)
  function attachNames(anchors, nameLines){
    for(const nl of nameLines){
      let best = null, bd = 1e9;
      for(const a of anchors){ if(a.p !== nl.p) continue; const d = Math.abs(a.y - nl.y); if(d < bd){ bd = d; best = a; } }
      if(best && bd < 40) best.frags.push({y: nl.y, s: nl.s});
    }
    const JUNK = /^(SUB-?\s?DIVISION|SUBDIVISION|DIVISION|SPLIT|AFTER\b|VALUE\b|GROWTH|DIRECT|PLAN\b|SHARES?\b|EACH\b|PAID\b|[^A-Z]*\/-)/i;
    for(const a of anchors){
      const fr = a.frags.sort((u, v) => v.y - u.y);
      while(fr.length > 1 && fr[0].y > a.y && JUNK.test(fr[0].s)) fr.shift();
      a.nameRaw = fr.map(f => f.s).join(' ').replace(/\s+/g, ' ').trim();
    }
  }
  function parseCAS(lines){
    const T = lines.map(textOf);
    let asOf = '';
    for(const s of T){
      let m = s.match(/HOLDING STATEMENT AS ON\s*(\d{2}-\d{2}-\d{4})/i) || s.match(/period from .*? to (\d{1,2}-[A-Za-z]{3}-\d{4})/i);
      if(m){ asOf = day(m[1]); break; }
    }
    if(!asOf) for(const s of T){ const m = s.match(/\bTO\s+(\d{2}-\d{2}-\d{4})/); if(m){ asOf = day(m[1]); break; } }
    // demat accounts listed in the account details, in order
    const dps = [];
    T.forEach(s => { const m = s.match(/DP Name\s*:\s*(.+?)\s+DP ID\s*:\s*(\d+)\s+CLIENT ID\s*:\s*(\d+)/i); if(m && !dps.some(d => d.bo === m[2] + m[3])) dps.push({name: m[1].trim(), bo: m[2] + m[3]}); });
    const out = [], folios = [];
    // 1) demat holding statements: one section per account, starting at its "BO ID" line
    let sec = null, secIdx = -1, anchors = [], names = [];
    const flush = () => {
      if(!sec) return;
      attachNames(anchors, names);
      for(const a of anchors) if(a.hold) out.push({kind: 'demat', account: sec.account, dp: sec.dp, isin: a.isin, nameRaw: a.nameRaw, qty: a.qty, price: a.price, value: a.value});
      sec = null; anchors = []; names = [];
    };
    let inFolios = false, folioAnchors = [], folioNames = [];
    for(let i = 0; i < lines.length; i++){
      const l = lines[i], s = T[i];
      if(/BO\s*ID/i.test(s) && /DP\s*Name/i.test(s)){
        flush(); secIdx++;
        const garbled = letters(s.replace(/BO\s*ID.*$/i, '').replace(/DP\s*Name\s*:?/i, ''));
        const dp = dps.find(d => letters(d.name).split(/(?=)/).length && isSubseq(letters(d.name.split(/\s+/)[0]), garbled)) || dps[secIdx] || {name: 'Demat'};
        sec = {dp: dp.name, account: accountLabel(dp.name)};
        continue;
      }
      if(/Scheme Name/i.test(s) && /Folio/i.test(s) && /NAV/i.test(s)){ flush(); inFolios = true; continue; }
      if(inFolios){
        if(/Grand Total/i.test(s)){ inFolios = false; continue; }
        const k = l.items.findIndex(it => /^IN[EF][A-Z0-9]{9}\b/.test(it.str) && it.x > 60);   // pdf.js sometimes joins the ISIN and folio into one piece
        if(k >= 0){
          const rest = l.items.slice(k).map(it => it.str).join(' ');
          const m = rest.match(/^(IN[EF][A-Z0-9]{9})\s+(\S+)\s+([\d,]*\.?\d+)\s+([\d,]+\.\d+)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})\s+(-?[\d.]+)\s*$/);
          if(m){
            const left = l.items.slice(0, k).filter(it => !DEVANAGARI.test(it.str)).map(it => it.str).join(' ');
            folioAnchors.push({p: l.p, y: l.y, frags: left ? [{y: l.y, s: left}] : [], isin: m[1], folio: m[2], qty: num(m[3]), price: num(m[4]), cost: num(m[5]), value: num(m[6])});
            continue;
          }
        }
        const left = l.items.filter(it => it.x < 105 && !DEVANAGARI.test(it.str)).map(it => it.str).join(' ').trim();
        if(left && l.items.every(it => it.x < 105 || DEVANAGARI.test(it.str)) && !/^(Scheme|Name|Notes?)\b/i.test(left) && !/Page \d/i.test(left)) folioNames.push({p: l.p, y: l.y, s: left});
        continue;
      }
      if(!sec) continue;
      if(/Portfolio Value/i.test(s)){ flush(); continue; }
      const first = l.items[0], fm = first && first.str.match(/^(IN[EF][A-Z0-9]{9})\b\s*(.*)$/);
      if(fm && first.x < 60){
        const s2 = (fm[2] ? fm[2] + ' ' : '') + l.items.slice(1).map(it => it.str).join(' ');
        const isTxn = /\d{2}-\d{2}-\d{4}/.test(s2);
        const m = !isTxn && s2.match(/([\d,]*\.\d{3})\s+(--|[\d,.]+)\s+(--|[\d,.]+)\s+(--|[\d,.]+)\s+([\d,]*\.\d{3})\s+([\d,]*\.\d{2,4})\s+([\d,]*\.\d{2})\s*$/);
        const frag = l.items.slice(1).filter(it => it.x < 240 && !/^[\d,.\-]+$/.test(it.str) && !/\d{6,}/.test(it.str)).map(it => it.str).join(' ');
        anchors.push({p: l.p, y: l.y, frags: frag ? [{y: l.y, s: frag}] : [], isin: fm[1], hold: !!m, qty: m ? num(m[5]) : 0, price: m ? num(m[6]) : 0, value: m ? num(m[7]) : 0});
        continue;
      }
      // name-only lines sit in the security column
      const nameItems = l.items.filter(it => it.x >= 60 && it.x < 240 && !DEVANAGARI.test(it.str));
      if(nameItems.length && nameItems.length === l.items.filter(it => !DEVANAGARI.test(it.str)).length && !/^(ISIN|Security|Market|Value|Price|Transaction|Date|Op\.?|Bal|Cl\.)/i.test(nameItems[0].str))
        names.push({p: l.p, y: l.y, s: nameItems.map(it => it.str).join(' ')});
    }
    flush();
    attachNames(folioAnchors, folioNames);
    for(const a of folioAnchors) folios.push({kind: 'folio', account: 'MF folios', isin: a.isin, folio: a.folio, nameRaw: a.nameRaw.replace(/^[A-Z0-9]{2,8}\s*-\s*/, ''), qty: a.qty, price: a.price, cost: a.cost, value: a.value});
    const holdings = out.concat(folios).map(h => ({...h, isFund: h.isin.startsWith('INF')}));
    holdings.forEach(h => { h.name = h.kind === 'folio' ? cleanFundName(h.nameRaw) : cleanCasName(h.nameRaw, h.isFund); });
    return {asOf, accounts: dps.map(d => ({name: d.name, label: accountLabel(d.name)})), holdings, total: holdings.reduce((s, h) => s + h.value, 0)};
  }
  function parseUsStatement(lines){
    const T = lines.map(textOf);
    let asOf = '', inHold = false;
    for(const s of T){ const m = s.match(/Period:\s*([A-Za-z]+)\s*-\s*(\d{4})/); if(m && MON[m[1].toLowerCase()]){ asOf = monthEnd(+m[2], MON[m[1].toLowerCase()]); break; } }
    const holdings = [];
    for(const s of T){
      if(/^Holdings\b/i.test(s) || /^Symbol Description Quantity/i.test(s)){ inHold = true; continue; }
      if(/^(Income|Fees|Transaction|Deposit)/i.test(s)){ inHold = false; continue; }
      if(!inHold) continue;
      const m = s.match(/^([A-Z][A-Z0-9.\-]{0,7})\s+(.+?)\s+([\d,]*\.?\d+)\s+\$([\d,]+\.\d+)\s+\$([\d,]+\.\d+)\s+\$([\d,]+\.\d+)\s+(-?)\$([\d,]+\.\d+)\s+\$([\d,]+\.\d+)\s*$/);
      if(!m) continue;
      holdings.push({symbol: m[1], nameRaw: m[2], qty: num(m[3]), priceUsd: num(m[4]), valueUsd: num(m[5]), costUsd: num(m[9]), etf: /\bETF\b|\bFDS\b|\bTRUST\b|\bFUND\b/i.test(m[2])});
    }
    // "Class A/C" only matters when two holdings would otherwise share a name (e.g. Alphabet)
    const base = {}; holdings.forEach(h => { h.name = cleanUsName(h.nameRaw); base[h.name] = (base[h.name] || 0) + 1; });
    holdings.forEach(h => { const c = h.nameRaw.match(/\bCL(?:ASS)? ([A-C])\b/i); if(base[h.name] > 1 && c) h.name += ` (Class ${c[1].toUpperCase()})`; });
    // for Schedule FA: uninvested cash, dividends and US tax withheld, and the broker's account number
    let cash = 0, account = '', inInc = false; const div = [];
    for(const s of T){
      const c = s.match(/^\*?Cash USD\b.*?\$([\d,]+\.\d+)/); if(c && !cash) cash = num(c[1]);
      const a = s.match(/Account No:?\s*(\d{5,})/); if(a && !account) account = a[1];
      if(/^Income\b/i.test(s)){ inInc = true; continue; }
      if(/^(Holdings|Fees|Transaction|Deposit|Trade Activity)/i.test(s)){ inInc = false; continue; }
      if(!inInc) continue;
      const d = s.match(/^(\d{2}\/\d{2}\/\d{4})\s+(Dividends|Div\. Adj\(NRA Withheld\))\s+([A-Z][A-Z0-9.\-]{0,7})\s+.*?(-?)\$([\d,]+\.\d+)\s*$/);
      if(d) div.push({date: usDay(d[1]), symbol: d[3], usd: (d[4] ? -1 : 1) * num(d[5]), kind: /Withheld/.test(d[2]) ? 'tax' : 'div'});
    }
    return {asOf, holdings, totalUsd: holdings.reduce((s, h) => s + h.valueUsd, 0), cash, div, account};
  }

  /* ---------- putting it together ---------- */
  // First in, first out: sells use up the oldest purchases. Sells with nothing left to use up belong to purchases
  // from before the history starts, so they are skipped.
  function fifo(trades){
    const lots = [];
    for(const t of trades){
      if(t.side === 'buy'){ if(t.qty > 0) lots.push({date: t.date, qty: t.qty, cost: t.amount}); continue; }
      let q = t.qty;
      while(q > 1e-9 && lots.length){ const l = lots[0], take = Math.min(q, l.qty); l.cost -= l.cost * take / l.qty; l.qty -= take; q -= take; if(l.qty <= 1e-9) lots.shift(); }
    }
    return {lots, qty: lots.reduce((s, l) => s + l.qty, 0), cost: lots.reduce((s, l) => s + l.cost, 0)};
  }
  // Replays your orders and the company events above in date order, first in first out, giving the lots left in each ISIN.
  // snapDates (optional, ascending 'YYYY-MM-DD'): also return what was held at the end of each of those days,
  // snaps[i] = {key: [qty, cost]}. Used for the growth chart.
  function simulate(trades, events, snapDates){
    events = events || CORP;
    const lots = {}, L = k => lots[k] || (lots[k] = []), held = k => L(k).reduce((s, l) => s + l.qty, 0);
    const steps = trades.map(t => ({d: t.date, o: 1, t})).concat(events.map(e => ({d: e.record, o: 0, e}))).sort((a, b) => a.d.localeCompare(b.d) || a.o - b.o);
    const notes = {}, snaps = [], SD = snapDates || [], sales = [];
    const note = (k, s) => { (notes[k] = notes[k] || []).push(s); };
    const snap = () => { const o = {}; for(const k in lots){ let q = 0, c = 0; for(const l of lots[k]){ q += l.qty; c += l.cost; } if(q > 1e-9) o[k] = [q, c]; } snaps.push(o); };
    for(const st of steps){
      while(snaps.length < SD.length && SD[snaps.length] < st.d) snap();
      if(st.t){
        const t = st.t;
        if(t.side === 'buy'){ if(t.qty > 0) L(t.isin).push({date: t.date, qty: t.qty, cost: t.amount}); continue; }
        let q = t.qty; const ls = L(t.isin), used = [];
        while(q > 1e-9 && ls.length){ const l = ls[0], take = Math.min(q, l.qty), c = l.cost * take / l.qty; used.push({date: l.date, qty: take, cost: c}); l.cost -= c; l.qty -= take; q -= take; if(l.qty <= 1e-9) ls.shift(); }
        // what each sale used up, oldest first (for capital gains); qty not found in the history is 'missing'
        sales.push({key: t.isin, date: t.date, qty: t.qty, proceeds: t.amount, lots: used, missing: q > 1e-9 ? q : 0, t});
        continue;
      }
      const e = st.e;
      if(e.type === 'bonus'){
        const n = Math.floor(held(e.isin) * e.get / e.per + 1e-9);
        if(n > 0){ L(e.isin).push({date: e.record, qty: n, cost: 0}); note(e.isin, `${n} bonus share${n === 1 ? '' : 's'} (${e.get}:${e.per}, ${e.record}) at no cost`); }
      } else if(e.type === 'demerger'){
        const from = L(e.from), h = held(e.from); if(h <= 0) continue;
        const exact = h * e.get / e.per, n = Math.floor(exact + 1e-9); if(n <= 0) continue;
        for(const l of from){ const c = l.cost * e.costShare; L(e.to).push({date: l.date, qty: l.qty * e.get / e.per * n / exact, cost: c * n / exact}); l.cost -= c; }
        note(e.to, `${n} share${n === 1 ? '' : 's'} received in a demerger (${e.record}), with ${(e.costShare * 100).toFixed(2)}% of the parent's cost`);
        note(e.from, `${(e.costShare * 100).toFixed(2)}% of the cost moved to the demerged company (${e.record})`);
      } else if(e.type === 'merger'){
        const from = L(e.from), h = held(e.from); if(h <= 0) continue;
        const exact = h * e.get / e.per, n = Math.floor(exact + 1e-9);
        for(const l of from) L(e.to).push({date: l.date, qty: l.qty * e.get / e.per * n / exact, cost: l.cost * n / exact});
        lots[e.from] = [];
        note(e.to, `${n} share${n === 1 ? '' : 's'} received in a merger (${e.get} for ${e.per}, ${e.record})`);
      }
    }
    while(snaps.length < SD.length) snap();
    for(const k in lots) lots[k].sort((a, b) => a.date.localeCompare(b.date));
    return {lots, notes, snaps, sales};
  }
  // First in, first out means what you still hold is always your most recent purchases. So when older history is
  // missing (sells bigger than the purchases listed), take the newest purchases that add up to what you hold.
  function newestLots(buys, held){
    const out = []; let need = held;
    for(const b of [...buys].sort((x, y) => y.date.localeCompare(x.date))){
      if(need <= 1e-6) break;
      const take = Math.min(need, b.qty); out.push({date: b.date, qty: take, cost: b.amount * take / b.qty}); need -= take;
    }
    return {lots: out.reverse(), qty: held - Math.max(0, need), cost: out.reduce((s, l) => s + l.cost, 0)};
  }

  // Ratios that splits and bonus issues produce (2-for-1 split, 1:1 bonus, 1:10 bonus, 5-for-1 split, or a split plus a bonus).
  // Shares are whole numbers, so the multiplied order quantity has to land exactly on what you hold.
  const BONUS = [2, 1.5, 4 / 3, 1.25, 1.2, 1.1, 3, 4, 5], SPLIT = [1, 2, 4, 5, 10];
  function splitFactor(fromQty, toQty){
    if(!(toQty > fromQty)) return 0;
    for(const s of SPLIT) for(const b of [1, ...BONUS]){ const f = s * b; if(f > 1 && Math.abs(fromQty * f - toQty) < 0.01) return f; }
    return 0;
  }
  const close = (a, b) => Math.abs(a - b) <= Math.max(0.002, 0.005 * Math.max(a, b));
  const fmtQ = q => String(+q.toFixed(3));

  function costFromStockOrders(isin, held, orders, sim){
    sim = sim || simulate(orders);
    const issuer = isin.slice(0, 7), lotsOf = k => sim.lots[k] || [], sum = (ls, f) => ls.reduce((s, l) => s + l[f], 0);
    const same = lotsOf(isin);
    // older ISINs of the same company (a split changes the ISIN); only for company shares, since all of a fund house's schemes share a prefix
    const related = isin.startsWith('INE') ? Object.keys(sim.lots).filter(k => k !== isin && k.slice(0, 7) === issuer && !MERGERS[k] && sum(lotsOf(k), 'qty') > 1e-9) : [];
    const oldLots = related.flatMap(lotsOf);
    const ordQty = sum(same, 'qty') + sum(oldLots, 'qty'), cost = sum(same, 'cost') + sum(oldLots, 'cost'), lots = same.concat(oldLots).sort((a, b) => a.date.localeCompare(b.date));
    const ev = (sim.notes[isin] || []).join('; '), evNote = ev ? ev.charAt(0).toUpperCase() + ev.slice(1) + '.' : '';
    if(ordQty <= 1e-9) return {invested: 0, costOk: false, lots: [], note: 'No purchase of this in your order history. It may have come from a demerger, a gift, or another account. Add what it cost you.'};
    if(close(ordQty, held)) return {invested: cost, costOk: true, lots, note: evNote};
    const f = splitFactor(ordQty, held);
    if(f) return {invested: cost, costOk: true, lots, note: (evNote ? evNote + ' ' : '') + `You hold ${fmtQ(held)} shares and your orders show ${fmtQ(ordQty)}: a split or bonus issue (×${+f.toFixed(2)}). Total cost stays the same.`};
    if(held < ordQty) return {invested: cost * held / ordQty, costOk: true, lots, note: `Your orders show ${fmtQ(ordQty)} shares but ${fmtQ(held)} are here; the cost is scaled to what you hold.`};
    return {invested: cost, costOk: false, partial: true, lots, note: `${fmtQ(held - ordQty)} of these ${fmtQ(held)} shares aren't in your order history (bought before it starts, moved in from another account, a bonus, or a merger). The cost shown covers only the ${fmtQ(ordQty)} in your orders.`};
  }
  function matchFund(name, orderNames){
    let best = null, bs = 0;
    for(const n of orderNames){ const s = similarity(name, n); if(s > bs){ bs = s; best = n; } }
    return bs >= 0.75 ? best : null;
  }

  // src: {cas, us, gStocks, gMF, usTrades}; ovr: {key: {invested}}
  function build(src, ovr){
    ovr = ovr || {};
    const H = [], issues = [];
    const gS = (src.gStocks && src.gStocks.trades) || [], gM = (src.gMF && src.gMF.trades) || [];
    const fundNames = [...new Set(gM.map(t => t.name))], sim = simulate(gS);
    if(src.cas){
      for(const c of src.cas.holdings){
        const isEtf = c.isFund && /\bETF\b|\bBEES\b/i.test(c.nameRaw + ' ' + c.name);
        const cls = c.isFund ? (isEtf ? 'in_etf' : 'mf') : 'in_stock';
        const key = `${c.account}|${c.isin}${c.folio ? '|' + c.folio : ''}`;
        let r = {invested: 0, costOk: false, lots: [], note: ''}, name = c.name;
        if(c.kind === 'folio'){
          r = {invested: c.cost, costOk: c.cost > 0, lots: [], note: c.cost > 0 ? '' : 'The CAS has no cost for this folio.'};
          const fn = matchFund(c.name, fundNames); if(fn) r.lots = fifo(gM.filter(t => t.name === fn)).lots;
        } else if(c.account === 'Groww' && gS.length && (!c.isFund || gS.some(t => t.isin === c.isin))){
          r = costFromStockOrders(c.isin, c.qty, gS, sim);
        } else if(c.account === 'Groww' && c.isFund && gM.length){
          const fn = matchFund(c.name, fundNames);
          if(fn){
            const tr = gM.filter(t => t.name === fn), f = fifo(tr);
            const bought = tr.filter(t => t.side === 'buy').reduce((s, t) => s + t.qty, 0), sold = tr.filter(t => t.side === 'sell').reduce((s, t) => s + t.qty, 0);
            const nl = sold > bought - 1e-6 || f.qty < c.qty - 1e-3 ? newestLots(tr.filter(t => t.side === 'buy'), c.qty) : null;
            if(close(f.qty, c.qty)) r = {invested: f.cost, costOk: true, lots: f.lots, note: ''};
            else if(nl && close(nl.qty, c.qty)) r = {invested: nl.cost, costOk: true, lots: nl.lots, note: 'Your Groww history doesn\u2019t go back far enough to replay every sale, so the cost is taken from your most recent purchases, which are the units still held when the oldest are sold first.'};
            else if(f.qty > c.qty) r = {invested: f.cost * c.qty / f.qty, costOk: true, lots: f.lots, note: `Your Groww orders show ${fmtQ(f.qty)} units of this fund across your demat and folio; the cost is split by units.`};
            else r = {invested: f.cost, costOk: false, partial: f.qty > 0, lots: f.lots, note: `${fmtQ(c.qty - f.qty)} of these ${fmtQ(c.qty)} units aren't in your Groww order history. The cost shown covers only the ${fmtQ(f.qty)} that are.`};
          } else r.note = 'Couldn’t find this fund in your Groww order history. Add what it cost you.';
        } else {
          r.note = c.account === 'Groww' ? 'Add your Groww order history to fill in the cost, or type it in.' : `Add what this cost you. Order history from ${c.account} isn’t supported yet.`;
        }
        const o = ovr[key];
        if(o && o.invested != null){ r.invested = o.invested; r.costOk = true; r.note = 'Cost entered by you.'; }
        H.push({id: 'i:' + key, key, src: 'cas', name, cls, account: c.account, isin: c.isin, folio: c.folio || '', qty: c.qty, value: c.value, invested: Math.round(r.invested * 100) / 100, costOk: r.costOk, note: r.note, asOf: src.cas.asOf, lots: r.lots.map(l => ({date: l.date, qty: +l.qty.toFixed(6), cost: Math.round(l.cost * 100) / 100}))});
        if(!r.costOk) issues.push(key);
      }
    }
    if(src.us){
      const fxNow = fxFor(src.us.asOf), ut = (src.usTrades && src.usTrades.trades) || [];
      for(const u of src.us.holdings){
        const key = `INDmoney US|${u.symbol}`;
        const buys = ut.filter(t => t.symbol === u.symbol && t.side === 'buy');
        const usd = buys.reduce((s, t) => s + t.amount, 0);
        const fxCost = usd > 0 ? buys.reduce((s, t) => s + t.amount * fxFor(t.date), 0) / usd : fxNow;
        let invested = u.costUsd * fxCost, note = usd > 0 ? '' : `Dollar cost converted at the ${src.us.asOf.slice(0, 7)} rate. Add the US trades report for the rate when you bought.`;
        const o = ovr[key]; if(o && o.invested != null){ invested = o.invested; note = 'Cost entered by you.'; }
        H.push({id: 'i:' + key, key, src: 'us', name: u.name, cls: u.etf ? 'us_etf' : 'us_stock', account: 'INDmoney US', symbol: u.symbol, qty: u.qty, value: Math.round(u.valueUsd * fxNow * 100) / 100, invested: Math.round(invested * 100) / 100, costOk: true, note, asOf: src.us.asOf, valueUsd: u.valueUsd, costUsd: u.costUsd, fx: fxNow, fxCost: +fxCost.toFixed(4)});
      }
    }
    if(src.us && src.us.cash > 0.5){
      // money sitting uninvested in the US account: counted at what it is, so it adds no gain
      const fx = fxFor(src.us.asOf), key = 'INDmoney US|CASH';
      H.push({id: 'i:' + key, key, src: 'us', name: 'Cash in US account', cls: 'us_cash', account: 'INDmoney US', symbol: 'USD', qty: src.us.cash, value: Math.round(src.us.cash * fx * 100) / 100, invested: Math.round(src.us.cash * fx * 100) / 100, costOk: true, note: 'Uninvested dollars in your INDmoney US account.', asOf: src.us.asOf, valueUsd: src.us.cash, costUsd: src.us.cash, fx, fxCost: fx});
    }
    return {holdings: H, issues};
  }

  // Revalue imported holdings with newer prices: Indian shares/ETFs/funds by ISIN (daily close / NAV),
  // US holdings by ticker (live quote, converted at the latest rupee rate). Quantities and costs stay from the statements.
  // live: {in: {ISIN: [price, 'YYYY-MM-DD']}, us: {TICKER: [price, 'YYYY-MM-DD']}, fx: {rate, date}}
  function applyPrices(holdings, live){
    if(!live) return holdings;
    const inP = live.in || {}, usP = live.us || {}, fx = live.fx && live.fx.rate > 0 ? live.fx : null;
    return holdings.map(h => {
      if(h.src === 'cas' && h.isin && inP[h.isin] && h.qty > 0){
        const [px, d] = inP[h.isin];
        if(!(px > 0) || (h.asOf && d < h.asOf)) return h;
        return {...h, stmtValue: h.stmtValue != null ? h.stmtValue : h.value, stmtAsOf: h.stmtAsOf || h.asOf, value: Math.round(h.qty * px * 100) / 100, price: px, asOf: d, priced: h.isin.startsWith('INF') && !/ETF|BEES/i.test(h.name) ? 'NAV' : 'close'};
      }
      if(h.cls === 'us_cash'){ if(!fx) return h; const v = Math.round(h.valueUsd * fx.rate * 100) / 100; return {...h, value: v, invested: v, fx: fx.rate}; }
      if(h.src === 'us' && h.symbol && h.qty > 0 && (usP[h.symbol] || fx)){
        const q = usP[h.symbol], rate = fx ? fx.rate : h.fx, pxUsd = q ? q[0] : h.valueUsd / h.qty;
        if(!(pxUsd > 0)) return h;
        const d = q ? q[1] : h.asOf;
        if(h.asOf && d < h.asOf) return h;
        return {...h, stmtValue: h.stmtValue != null ? h.stmtValue : h.value, stmtAsOf: h.stmtAsOf || h.asOf, valueUsd: Math.round(h.qty * pxUsd * 100) / 100, value: Math.round(h.qty * pxUsd * rate * 100) / 100, price: pxUsd, fx: rate, asOf: q ? d : h.asOf, priced: q ? 'live' : h.priced};
      }
      return h;
    });
  }

  return {applyPrices, FX, fxFor, day, titleCase, cleanCasName, cleanFundName, cleanUsName, similarity, detectSheet, detectPdf, parseGrowwStocks, parseGrowwMF, parseUsTrades, parseCAS, parseUsStatement, fifo, simulate, newestLots, matchFund, CORP, splitFactor, costFromStockOrders, build};
})();
if(typeof module !== 'undefined') module.exports = IMP;
