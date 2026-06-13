# Evalue — offline, encrypted freelancing & finance app (PWA)

A phone-first, **fully offline** personal-finance app built around freelancing
income. It's an installable Progressive Web App — plain HTML/CSS/JS, **no server,
no build, no internet** once installed — and all your data is **encrypted on the
device behind a master password**.

> The full reference is
> [`docs/Evalue_Documentation.odt`](docs/Evalue_Documentation.odt).

## What it does

- **🔒 Locked & encrypted** — a master password gates the app; the whole dataset
  is encrypted at rest with AES-GCM (key derived via PBKDF2). It re-locks every
  time you open it, and the password is never stored.
- **💼 Freelance earnings** — log freelance work in project folders. Enter
  **USD + a conversion rate** and it computes INR, your **45/55 partner split**,
  and the **30% tax / 50% invest / 20% personal** allocation. Mark a payment
  **Received** and it funds that month.
- **🎯 Budget & pools** — the received money drives a monthly budget (Food 33 /
  Travel 22 / Extra 45), a **buffer** that auto-covers overspend, an **emergency
  fund** (fills to a cap, overflow → investment), and an **investment** pot.
- **📅 Expenses** — day-by-day spending with notes; the dashboard shows your
  **net position** (available − spent), charts, and the live pools.
- **🗂️ Data** — export a JSON backup or a multi-tab `.xls` of your projects;
  import to restore; everything stays on the phone.

## Why it works offline

- **Service worker** (`sw.js`) caches the whole app on first load and serves it
  from the phone — opens with no internet.
- **Everything is bundled locally**: Chart.js (`js/vendor/`), the Inter font
  (`fonts/`), all CSS/JS. The app makes **zero external network calls**.
- **Data lives in `localStorage`, encrypted**. The seed (`js/seed.js`) is empty —
  you start fresh.

## Structure

```
evalue_mobile/
├── index.html             ← the whole app (lock screen + Dashboard / Add / Data)
├── manifest.webmanifest   ·  sw.js   ← PWA metadata + offline cache
├── css/{fonts.css, style.css}
├── fonts/inter.woff2       ← self-hosted font (no Google Fonts call)
├── js/
│   ├── vendor/chart.umd.min.js  ← bundled Chart.js (no CDN)
│   ├── crypto.js          ← password lock + AES-GCM encryption (Web Crypto)
│   ├── finance.js         ← the money engine (pure, unit-tested)
│   ├── xlsx.js            ← multi-sheet spreadsheet export (no deps)
│   ├── seed.js            ← initial data (empty — fresh start)
│   ├── store.js           ← encrypted localStorage data layer
│   └── app.js             ← UI + charts + lock flow
└── icons/                 ← app icons (192 / 512 / maskable)
docs/                      ← Evalue_Documentation.odt + build_docs.py
```

## Run / install

A PWA needs a **secure context** (https or `localhost`) — required for both the
service worker and the Web Crypto used by the lock.

**GitHub Pages:** push the repo, enable **Pages** for the branch, open
`https://<user>.github.io/<repo>/evalue_mobile/` in Chrome on the phone, then
**Add to Home screen / Install app**. It then runs fully offline; you set a
password on first open and unlock with it each time.

> Pages needs a **public** repo to publish on the free plan — you can switch it
> private again after installing (the app is already cached on the phone).

**Local test:**
```bash
cd evalue_mobile
python3 -m http.server 8099   # then open http://localhost:8099
```

## Backups & safety

Your data is encrypted and lives **only on this device** — there's no cloud sync.
**If you forget the master password, the on-device data can't be recovered** (no
backdoor). So:

- **Export a backup** regularly (Data tab → download the JSON, or the `.xls`).
  The export is plain text, so it survives a forgotten password.
- Recovery if you forget: **Forgot password → Reset** (wipes & sets a new
  password) → **Import** your last backup.
- Keep that backup file somewhere you trust, since it is unencrypted.

## Rebuilding the docs

```bash
python3 docs/build_docs.py   # regenerates docs/Evalue_Documentation.odt
```
Edit `build_docs.py`, never the `.odt`. Commit both.
