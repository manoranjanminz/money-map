"""Daily closing prices for every Indian listed share/ETF (NSE, BSE as fallback) and every mutual fund NAV (AMFI),
keyed by ISIN. Covers the whole market, so the published file says nothing about anyone's holdings.
Writes out/in.json: {"asOf": {...}, "p": {ISIN: [price, "YYYY-MM-DD"]}}
Also keeps past prices in out/h/<ISIN>.json ({"p": [[YYYYMMDD, price], ...]}) for the growth chart:
- every NSE share: each trading day of the last ~400 days, month-end closes before that, back to 2019
- every mutual fund (AMFI NAV history): each day of the last ~120 days, Fridays before that for a year, then month ends
Prices are as traded (not adjusted for splits or bonuses); the app replays those events itself.
Gold: IBJA's published rates per gram by purity (the benchmark Indian jewellers and banks quote), plus how far they
sit above the world price converted to rupees, so the app can follow the world price live between IBJA updates."""
import re
import csv, datetime as dt, glob, io, json, os, sys, time, urllib.request, zipfile

UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
      'Accept': '*/*', 'Accept-Language': 'en-US,en;q=0.9'}

def get(url, tries=2):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except Exception as e:
            last = e; time.sleep(2)
    raise last

def recent_days(n=10):
    d = dt.date.today()
    for _ in range(n):
        if d.weekday() < 5: yield d
        d -= dt.timedelta(days=1)

MON3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
SERIES = ('EQ', 'BE', 'BZ', 'SM', 'ST')

def nse_day(d):
    """{ISIN: close} for one trading day, or {} if there is no file (holiday)."""
    try:
        raw = get(f"https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{d:%Y%m%d}_F_0000.csv.zip", tries=1)
        z = zipfile.ZipFile(io.BytesIO(raw)); rows = csv.DictReader(io.StringIO(z.read(z.namelist()[0]).decode('utf-8', 'replace')))
        return {r['ISIN'].strip(): float(r['ClsPric']) for r in rows if (r.get('ISIN') or '').strip() and r.get('ClsPric') and (r.get('SctySrs') or '').strip() in SERIES}
    except Exception:
        pass
    if d >= dt.date(2024, 7, 8): return {}
    try:   # the older bhavcopy format, used before July 2024
        raw = get(f"https://nsearchives.nseindia.com/content/historical/EQUITIES/{d.year}/{MON3[d.month - 1]}/cm{d:%d}{MON3[d.month - 1]}{d.year}bhav.csv.zip", tries=1)
        z = zipfile.ZipFile(io.BytesIO(raw)); rows = csv.DictReader(io.StringIO(z.read(z.namelist()[0]).decode('utf-8', 'replace')))
        return {r['ISIN'].strip(): float(r['CLOSE']) for r in rows if (r.get('ISIN') or '').strip() and r.get('CLOSE') and (r.get('SERIES') or '').strip() in SERIES}
    except Exception:
        return {}

def amfi_day(d):
    """{ISIN: NAV} for every fund on one day, from AMFI's NAV history report, or {} if there is none."""
    url = f"https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx?frmdt={d:%d-%b-%Y}&todt={d:%d-%b-%Y}"
    try: text = get(url, tries=2).decode('utf-8', 'replace')
    except Exception as e: print('AMFI history', d, e); return {}
    lines = text.splitlines()
    head = next((l.split(';') for l in lines if l.startswith('Scheme Code')), None)
    if not head: return {}
    def col(*names):
        for i, h in enumerate(head):
            if any(n.lower() in h.lower() for n in names): return i
        return None
    i1, i2, inav = col('Payout', 'Growth'), col('Reinvestment'), col('Net Asset Value')
    if i1 is None or inav is None: print('AMFI history: unexpected columns', head); return {}
    out = {}
    for line in lines:
        f = line.split(';')
        if len(f) < len(head) or not f[0].strip().isdigit(): continue
        try: nav = float(f[inav])
        except ValueError: continue
        for i in (i1, i2):
            if i is None: continue
            isin = f[i].strip()
            if len(isin) == 12 and isin.startswith('IN') and nav > 0: out[isin] = nav
    return out

SYM = {}

def nse():
    for d in recent_days():
        url = f"https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{d:%Y%m%d}_F_0000.csv.zip"
        try: raw = get(url)
        except Exception as e: print('NSE', d, 'missing:', e); continue
        z = zipfile.ZipFile(io.BytesIO(raw)); text = z.read(z.namelist()[0]).decode('utf-8', 'replace')
        out = {}
        for r in csv.DictReader(io.StringIO(text)):
            isin, px = (r.get('ISIN') or '').strip(), r.get('ClsPric')
            if isin and px and (r.get('SctySrs') or '').strip() in ('EQ', 'BE', 'BZ', 'SM', 'ST'):
                out[isin] = [round(float(px), 4), d.isoformat()]
                if (r.get('TckrSymb') or '').strip() in ('GOLDBEES', 'NIFTYBEES'): SYM[r['TckrSymb'].strip()] = isin
        if out: return out, d.isoformat()
    return {}, None

def bse():
    for d in recent_days():
        url = f"https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_{d:%Y%m%d}_F_0000.CSV"
        try: text = get(url).decode('utf-8', 'replace')
        except Exception as e: print('BSE', d, 'missing:', e); continue
        out = {}
        for r in csv.DictReader(io.StringIO(text)):
            isin, px = (r.get('ISIN') or '').strip(), r.get('ClsPric')
            if isin and px: out[isin] = [round(float(px), 4), d.isoformat()]
        if out: return out, d.isoformat()
    return {}, None

LIQUID_CATS = (
    ('overnight', re.compile(r'overnight\s+fund', re.I)),
    ('liquid', re.compile(r'liquid\s+fund', re.I)),
    ('ultrashort', re.compile(r'ultra\s+short', re.I)),
    ('moneymarket', re.compile(r'money\s+market', re.I)),
    ('arbitrage', re.compile(r'arbitrage\s+fund', re.I)),
)

def _liquid_cat(line):
    if ';' in line or 'open ended' not in line.lower(): return None
    for k, rx in LIQUID_CATS:
        if rx.search(line): return k
    return None

def _is_direct_growth(name):
    s = name.lower()
    if 'direct' not in s or 'growth' not in s: return False
    return not any(bad in s for bad in ('idcw', 'dividend', 'bonus', 'segregated', 'daily', 'weekly', 'fortnightly', 'monthly'))

def amfi(liquid_meta=None):
    for url in ('https://portal.amfiindia.com/spages/NAVAll.txt', 'https://www.amfiindia.com/spages/NAVAll.txt'):
        try: text = get(url).decode('utf-8', 'replace')
        except Exception as e: print('AMFI', url, e); continue
        lines = text.splitlines()
        # find columns by name: AMFI has changed the layout before (Plan and Option were added)
        head = next((l.split(';') for l in lines if l.startswith('Scheme Code')), None)
        if not head: print('AMFI', url, 'no header'); continue
        col = lambda name: next(i for i, h in enumerate(head) if name.lower() in h.lower())
        i_isin1, i_isin2, i_nav, i_date, i_name = col('Payout'), col('Reinvestment'), col('Net Asset Value'), col('Date'), col('Scheme Name')
        # newer files put the plan (Direct/Regular) and option (Growth/IDCW) in their own columns
        i_plan = next((i for i, h in enumerate(head) if h.strip().lower() == 'plan'), None)
        i_opt = next((i for i, h in enumerate(head) if h.strip().lower() == 'option'), None)
        out, latest, cur_cat = {}, None, None

        for line in lines:
            if ';' not in line:
                c = _liquid_cat(line)
                if c is not None or 'open ended' in line.lower() or 'close ended' in line.lower() or 'interval' in line.lower():
                    cur_cat = c
                continue
            f = line.split(';')
            if len(f) < len(head) or not f[0].strip().isdigit(): continue
            try: nav = float(f[i_nav]); day = dt.datetime.strptime(f[i_date].strip(), '%d-%b-%Y').date().isoformat()
            except ValueError: continue
            isin1, isin2 = f[i_isin1].strip(), f[i_isin2].strip()
            for isin in (isin1, isin2):
                if len(isin) == 12 and isin.startswith('IN'): out[isin] = [round(nav, 4), day]
            if liquid_meta is not None and cur_cat and len(isin1) == 12 and isin1.startswith('INF') and nav > 0:
                sname = f[i_name].strip()
                full = ' '.join([sname] + [f[i].strip() for i in (i_plan, i_opt) if i is not None])
                if _is_direct_growth(full):
                    liquid_meta[isin1] = {'isin': isin1, 'name': sname, 'cat': cur_cat, 'nav': round(nav, 4), 'date': day}
            latest = max(latest or day, day)
        print('AMFI', url, len(out), 'ISINs, latest', latest)
        if out: return out, latest
    return {}, None

KEEP_DAILY = 400

def history(today_closes, today, today_navs=None):
    """Update out/h/*.json with today's closes, and fill in the past on the first run (or if it is incomplete)."""
    os.makedirs('out/h', exist_ok=True)
    H = {}
    for f in glob.glob('out/h/*.json'):
        try: H[os.path.basename(f)[:-5]] = {int(a): b for a, b in json.load(open(f))['p']}
        except Exception: pass
    meta = json.load(open('out/h/_meta.json')) if os.path.exists('out/h/_meta.json') else {'done': []}
    done = set(meta['done'])
    nse_set = set(meta.get('nse', [])) | set(today_closes)   # everything ever traded on NSE (shares and ETFs)
    def add(d, closes):
        k = int(d.strftime('%Y%m%d'))
        for isin, px in closes.items(): H.setdefault(isin, {})[k] = round(px, 4)
        nse_set.update(closes)
        done.add(d.isoformat())
    if today: add(dt.date.fromisoformat(today), {k: v[0] for k, v in today_closes.items()})
    # funds: kept apart so an ETF's exchange close wins over its NAV
    F = {k: H.pop(k) for k in [k for k in H if k.startswith('INF') and k not in nse_set]}
    def addf(d, navs):
        k = int(d.strftime('%Y%m%d'))
        for isin, px in navs.items(): F.setdefault(isin, {})[k] = round(px, 4)
        done.add('f:' + d.isoformat())
    if today_navs:
        for isin, (px, day) in today_navs.items(): F.setdefault(isin, {})[int(day.replace('-', ''))] = round(px, 4)
    # wanted days: every weekday of the last KEEP_DAILY days, plus the last trading day of each month since 2019
    now, start, fetched = dt.date.today(), dt.date(2019, 1, 1), 0
    t0 = time.time()
    d = now - dt.timedelta(days=1)
    while d >= now - dt.timedelta(days=KEEP_DAILY):
        if d.weekday() < 5 and d.isoformat() not in done and time.time() - t0 < 2400:
            c = nse_day(d); fetched += 1; time.sleep(0.3)
            if c: add(d, c)
            else: done.add(d.isoformat())     # holiday: don't ask again
        d -= dt.timedelta(days=1)
    y, m = (now - dt.timedelta(days=KEEP_DAILY)).year, (now - dt.timedelta(days=KEEP_DAILY)).month
    while (y, m) >= (start.year, start.month):
        key = f'{y}-{m:02d}'
        if key not in done and time.time() - t0 < 2400:
            last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1))
            for back in range(7):
                d = last - dt.timedelta(days=back)
                if d.weekday() >= 5: continue
                c = nse_day(d); fetched += 1; time.sleep(0.3)
                if c: add(d, c); break
            done.add(key)
        m -= 1
        if m == 0: y, m = y - 1, 12
    # fund NAVs: every day of the last 120 days, Fridays for a year before that, then month ends
    d = now - dt.timedelta(days=1)
    while d >= now - dt.timedelta(days=KEEP_DAILY) and time.time() - t0 < 3000:
        recent = d >= now - dt.timedelta(days=120)
        if d.weekday() < 5 and (recent or d.weekday() == 4) and 'f:' + d.isoformat() not in done:
            c = amfi_day(d); fetched += 1
            if c: addf(d, c)
            elif not recent:   # a Friday holiday: use Thursday
                c = amfi_day(d - dt.timedelta(days=1)); fetched += 1
                if c: addf(d - dt.timedelta(days=1), c)
            done.add('f:' + d.isoformat())
        d -= dt.timedelta(days=1)
    y, m = (now - dt.timedelta(days=KEEP_DAILY)).year, (now - dt.timedelta(days=KEEP_DAILY)).month
    while (y, m) >= (start.year, start.month) and time.time() - t0 < 3000:
        key = f'f:{y}-{m:02d}'
        if key not in done:
            last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1))
            for back in range(6):
                d = last - dt.timedelta(days=back)
                c = amfi_day(d); fetched += 1
                if c: addf(d, c); break
            done.add(key)
        m -= 1
        if m == 0: y, m = y - 1, 12
    nfund = 0
    for isin, pts in F.items():
        if isin in nse_set: continue     # an ETF: its exchange closes are kept, not its NAV
        H[isin] = pts; nfund += 1
    meta.pop('fund_files', None); meta['nse'] = sorted(nse_set)
    # keep daily closes for the recent window, only the last close of each month before it
    cut = int((now - dt.timedelta(days=KEEP_DAILY)).strftime('%Y%m%d'))
    for isin, pts in H.items():
        last_of_month = {}
        for k in sorted(pts):
            if k < cut: last_of_month[k // 100] = k
        keep = set(last_of_month.values())
        json.dump({'p': [[k, pts[k]] for k in sorted(pts) if k >= cut or k in keep]}, open(f'out/h/{isin}.json', 'w'), separators=(',', ':'))
    old = (now - dt.timedelta(days=KEEP_DAILY + 10)).isoformat()
    meta['done'] = sorted(x for x in done if len(x.replace('f:', '')) == 7 or x.replace('f:', '') >= old)
    json.dump(meta, open('out/h/_meta.json', 'w'))
    print('history:', len(H) - nfund, 'shares,', nfund, 'funds,', fetched, 'past days fetched in', int(time.time() - t0), 's')

def gold():
    """{"date", "g": {"999": ₹/g, "916": ...}, "prem": IBJA 999 ÷ world price in ₹/g, "etf": Gold BeES ISIN}"""
    html = get('https://ibjarates.com/').decode('utf-8', 'replace')
    g = {k: float(v) for k, v in re.findall(r'id="GoldRatesCompare(\d{3})"[^>]*>\s*([\d.]+)\s*<', html)}
    if not g.get('999'): raise RuntimeError('no IBJA 999 rate on the page')
    out = {'date': next(recent_days()).isoformat(), 'g': g}
    try:
        xau = json.loads(get('https://api.gold-api.com/price/XAU'))['price']
        fx = json.loads(get('https://open.er-api.com/v6/latest/USD'))['rates']['INR']
        out['prem'] = round(g['999'] / (xau * fx / 31.1034768), 5); out['xau'] = xau; out['fx'] = fx
    except Exception as e: print('gold premium', e)
    if SYM.get('GOLDBEES'): out['etf'] = SYM['GOLDBEES']
    return out

def _ann_return(pts, days):
    """Annualised % return over `days` from ascending [[YYYYMMDD, nav], ...], or None."""
    if len(pts) < 2: return None
    d_end, p_end = pts[-1]
    if not p_end or p_end <= 0: return None
    t_end = dt.date(d_end // 10000, (d_end // 100) % 100, d_end % 100)
    target = t_end - dt.timedelta(days=days)
    best = None
    for dk, pk in pts:
        if pk <= 0: continue
        tk = dt.date(dk // 10000, (dk // 100) % 100, dk % 100)
        if tk <= target: best = (tk, pk)
        else: break
    if not best: return None
    t_start, p_start = best
    span = (t_end - t_start).days
    if span < max(14, int(days * 0.75)) or (target - t_start).days > 14: return None
    ret = ((p_end / p_start) ** (365.0 / span) - 1.0) * 100.0
    return round(ret, 2) if -10.0 <= ret <= 30.0 else None

def liquid_snapshot(liquid_meta, hist_dir='out/h'):
    """Compute trailing annualised returns for Direct Growth liquid/overnight/ultra-short/money-market/arbitrage funds."""
    funds = []
    for isin, info in liquid_meta.items():
        path = os.path.join(hist_dir, f'{isin}.json')
        pts = []
        if os.path.exists(path):
            try: pts = json.load(open(path)).get('p') or []
            except Exception: pts = []
        if not pts:
            k = int(info['date'].replace('-', ''))
            pts = [[k, info['nav']]]
        row = dict(info)
        for label, days in (('r1m', 30), ('r3m', 90), ('r6m', 180), ('r1y', 365)):
            r = _ann_return(pts, days)
            if r is not None: row[label] = r
        if any(k in row for k in ('r1m', 'r3m', 'r6m', 'r1y')):
            funds.append(row)
    funds.sort(key=lambda f: (f['cat'], -(f.get('r3m') if f.get('r3m') is not None else (f.get('r1y') if f.get('r1y') is not None else -999))))
    return funds

def sbi_ttbr():
    """SBI's daily USD telegraphic-transfer buying rate (the rate Schedule FA asks for), from the public archive at
    github.com/sahilgupta/sbi-fx-ratekeeper. Writes out/sbi_usd.json {"YYYY-MM-DD": rate}."""
    text = get('https://raw.githubusercontent.com/sahilgupta/sbi-fx-ratekeeper/main/csv_files/SBI_REFERENCE_RATES_USD.csv').decode('utf-8', 'replace')
    rows = list(csv.reader(io.StringIO(text)))
    head = [h.strip().upper() for h in rows[0]]
    i_d = next(i for i, h in enumerate(head) if 'DATE' in h)
    i_r = next(i for i, h in enumerate(head) if 'TT' in h and 'BUY' in h)
    out = {}
    for r in rows[1:]:
        try:
            d = r[i_d].strip()[:10]; v = float(r[i_r])
            if v > 0 and re.match(r'\d{4}-\d{2}-\d{2}$', d): out[d] = v
        except (ValueError, IndexError): continue
    if len(out) < 100: raise RuntimeError(f'only {len(out)} SBI rates; header {head}')
    json.dump(out, open('out/sbi_usd.json', 'w'), separators=(',', ':'))
    print('SBI TT buying rates', len(out), min(out), 'to', max(out), 'latest', out[max(out)])

def main():
    p, asOf, liquid_meta = {}, {}, {}
    eq, d = nse()
    if eq: asOf['nse'] = d
    else:
        eq, d = bse()
        if eq: asOf['bse'] = d
    p.update(eq)
    mf, d = amfi(liquid_meta)
    if mf: asOf['amfi'] = d
    try: history(eq if asOf.get('nse') else {}, asOf.get('nse'), mf)
    except Exception as e:
        import traceback; traceback.print_exc(); print('history failed:', e)
    for k, v in mf.items(): p.setdefault(k, v)   # exchange price wins for ETFs that also have a NAV
    print('equities', len(eq), 'funds', len(mf), asOf)
    if len(eq) < 500 and len(mf) < 1000: sys.exit('Too few prices fetched; not publishing.')
    os.makedirs('out', exist_ok=True)
    try: G = gold(); print('gold', G)
    except Exception as e: G = None; print('gold failed:', e)
    json.dump({'v': 1, 'gold': G, 'bench': {'nifty': SYM.get('NIFTYBEES')}, 'made': dt.datetime.utcnow().strftime('%Y-%m-%dT%H:%MZ'), 'asOf': asOf, 'p': p}, open('out/in.json', 'w'), separators=(',', ':'))
    print('size', os.path.getsize('out/in.json'))
    try: sbi_ttbr()
    except Exception as e: print('SBI rates failed:', e)
    try:
        lf = liquid_snapshot(liquid_meta)
        if lf:
            json.dump({'v': 1, 'asOf': asOf.get('amfi'), 'made': dt.datetime.utcnow().strftime('%Y-%m-%dT%H:%MZ'), 'funds': lf}, open('out/liquid.json', 'w'), separators=(',', ':'))
            print('liquid funds', len(lf), 'size', os.path.getsize('out/liquid.json'))
    except Exception as e:
        import traceback; traceback.print_exc(); print('liquid failed:', e)


if __name__ == '__main__': main()
