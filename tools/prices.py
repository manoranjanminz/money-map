"""Daily closing prices for every Indian listed share/ETF (NSE, BSE as fallback) and every mutual fund NAV (AMFI),
keyed by ISIN. Covers the whole market, so the published file says nothing about anyone's holdings.
Writes out/in.json: {"asOf": {...}, "p": {ISIN: [price, "YYYY-MM-DD"]}}"""
import csv, datetime as dt, io, json, os, sys, time, urllib.request, zipfile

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

def amfi():
    for url in ('https://portal.amfiindia.com/spages/NAVAll.txt', 'https://www.amfiindia.com/spages/NAVAll.txt'):
        try: text = get(url).decode('utf-8', 'replace')
        except Exception as e: print('AMFI', url, e); continue
        lines = text.splitlines()
        # find columns by name: AMFI has changed the layout before (Plan and Option were added)
        head = next((l.split(';') for l in lines if l.startswith('Scheme Code')), None)
        if not head: print('AMFI', url, 'no header'); continue
        col = lambda name: next(i for i, h in enumerate(head) if name.lower() in h.lower())
        i_isin1, i_isin2, i_nav, i_date = col('Payout'), col('Reinvestment'), col('Net Asset Value'), col('Date')
        out, latest = {}, None
        for line in lines:
            f = line.split(';')
            if len(f) < len(head) or not f[0].strip().isdigit(): continue
            try: nav = float(f[i_nav]); day = dt.datetime.strptime(f[i_date].strip(), '%d-%b-%Y').date().isoformat()
            except ValueError: continue
            for isin in (f[i_isin1].strip(), f[i_isin2].strip()):
                if len(isin) == 12 and isin.startswith('IN'): out[isin] = [round(nav, 4), day]
            latest = max(latest or day, day)
        print('AMFI', url, len(out), 'ISINs, latest', latest)
        if out: return out, latest
    return {}, None

def main():
    p, asOf = {}, {}
    eq, d = nse()
    if eq: asOf['nse'] = d
    else:
        eq, d = bse()
        if eq: asOf['bse'] = d
    p.update(eq)
    mf, d = amfi()
    if mf: asOf['amfi'] = d
    for k, v in mf.items(): p.setdefault(k, v)   # exchange price wins for ETFs that also have a NAV
    print('equities', len(eq), 'funds', len(mf), asOf)
    if len(eq) < 500 and len(mf) < 1000: sys.exit('Too few prices fetched; not publishing.')
    os.makedirs('out', exist_ok=True)
    json.dump({'v': 1, 'made': dt.datetime.utcnow().strftime('%Y-%m-%dT%H:%MZ'), 'asOf': asOf, 'p': p}, open('out/in.json', 'w'), separators=(',', ':'))
    print('size', os.path.getsize('out/in.json'))

if __name__ == '__main__': main()
