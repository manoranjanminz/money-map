# Money Map

A personal finance tracker for Indian bank statements. Add your statement (Excel, CSV or PDF, password-protected is fine) and see where your money goes: categories, needs vs wants, a money health score, trends, recurring payments.

**Open the app:** https://manoranjanminz.github.io/money-map/

## Private by design
- Statements are read **on your device**. Nothing is uploaded, and there is no bank login and no SMS reading.
- Data is stored in your browser on that device only. Use ⚙️ Settings → **Download backup** now and then, and **Restore from backup** to move to another phone or computer.
- Backups can be **locked with a passphrase** (AES-256-GCM, key from PBKDF2-SHA256, 600,000 rounds), so a backup kept on Google Drive or sent to yourself is unreadable without it. Restoring a locked backup asks for the passphrase.

## Install it on your phone
- **iPhone:** open the link in Safari → Share → **Add to Home Screen**.
- **Android:** open the link in Chrome → tap **📲 Install** (or Chrome menu ⋮ → Install app). On Android you can also share a statement from Gmail or Files straight to Money Map.

Once installed it opens full-screen and works offline.

## Investments
Switch to **📈 Investments** at the top to see your portfolio: total value, what you invested and your gain, how it's spread (by kind, by account, rupee vs dollar), and your biggest positions, with single companies above your chosen limit flagged. The same company held in two accounts (e.g. Groww and INDstocks, matched by ISIN) counts as one position. Add your statements and holdings fill in by themselves: the **CDSL CAS** (all demat holdings and mutual fund folios, with values), **Groww** stock and mutual fund order histories (what you paid and when), and the **INDmoney US** monthly statement and trades report (US holdings, converted to rupees at the monthly average rate). Splits, bonuses and mergers are matched up where the numbers allow; anything the files can't explain is marked *cost?* so you can fill it in. You can still type holdings in by hand. Your holdings total feeds into Net worth automatically.

**Latest prices:** a scheduled job (`.github/workflows/prices.yml`, `tools/prices.py`) publishes every weekday evening the closing price of every NSE-listed share/ETF and every mutual fund NAV (AMFI), keyed by ISIN, to the `prices` branch. It covers the whole market, so it reveals nothing about anyone's holdings. The app revalues your holdings from it; US stocks use live Finnhub quotes with your own free key, stored only on your device.

## What it understands
- SBI, HDFC, Kotak and similar layouts: `WDL TFR` / `DEP TFR` codes, wrapped PDF rows, Excel exports that are really text files.
- UPI narrations, company legal names (Bundl → Swiggy, Kiranakart → Zepto, ANI → Ola), shop QR codes vs. people.
- Salary paid in the first week counts for the previous month. Reimbursements, refunds, self-transfers, lending, fund withdrawals and big one-off purchases are kept out of spending and income.

## For development
| Path | What it is |
|---|---|
| `index.html` | The whole app (UI, with the `src/` modules bundled in) |
| `src/core.js` | Statement parsing and categorising, no browser needed |
| `src/invest.js` | Portfolio maths: merging holdings across accounts, allocation, concentration |
| `src/invimport.js` | Reading CAS, Groww and INDmoney files into holdings (cost, splits, dollar conversion) |
| `src/vault.js` | Locking and unlocking backups with a passphrase (WebCrypto) |
| `src/officecrypto.js` | Opens password-protected .xlsx files in the browser (WebCrypto) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable app: offline cache, home-screen icon, share target |
| `tests/` | `node --test tests/*.test.js` (runs automatically on every push) |

When changing the app, bump `VERSION` in `sw.js` so installed copies pick up new icons and files.
