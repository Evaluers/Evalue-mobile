# Evalue — Mobile (offline PWA)

A phone-friendly, **fully offline** version of the Evalue finance tracker.
Same data, same charts — installable to your home screen as a real app.

It is a static Progressive Web App: plain HTML/CSS/JS, **no server, no build, no
internet** required to run once installed. Your data lives in the phone's own
storage and never leaves it.

## What it does

- **Dashboard** — KPI cards + 6 charts (daily spend line, cumulative spend,
  category split, monthly savings, budget-vs-actual, monthly stacked).
- **Add** — log expenses, set monthly budgets, delete entries. Saved instantly.
- **Data** — Export/Import the **exact same `Evalue.json`** the desktop app uses,
  so the phone and PC stay compatible. Reset-to-seed and Wipe too.

## Why it works offline

- **Service worker** (`sw.js`) caches the whole app shell on first load, then
  serves it from the phone — so it opens with no internet.
- **Everything is bundled locally**: Chart.js (`js/vendor/`), the Inter font
  (`fonts/`), all CSS/JS. The app makes **zero external network calls**.
- **Data is in `localStorage`** (`js/store.js`), seeded on first run from
  `js/seed.js` (a snapshot of your current `Evalue.json`, 158 days).

## Files

```
evalue_mobile/
├── index.html             ← the whole app (3 tabs: Dashboard / Add / Data)
├── manifest.webmanifest   ← PWA metadata (name, icons, standalone)
├── sw.js                  ← service worker → offline caching
├── css/
│   ├── fonts.css          ← @font-face for the bundled Inter font
│   └── style.css          ← mobile-first dark theme
├── fonts/inter.woff2      ← self-hosted font (no Google Fonts call)
├── js/
│   ├── vendor/chart.umd.min.js  ← bundled Chart.js (no CDN)
│   ├── seed.js            ← initial data snapshot (from Evalue.json)
│   ├── store.js           ← localStorage data layer (same schema as Evalue.json)
│   └── app.js             ← UI + charts controller
└── icons/                 ← app icons (192 / 512 / maskable)
```

## Running it on your phone

A PWA must be opened from a **secure context** (https, or `localhost`) for the
service worker + offline install to work.

### Option 1 — GitHub Pages (recommended; works anywhere after first load)
1. Push this folder to a GitHub repo and enable **GitHub Pages** for the branch.
2. Open the Pages URL (`https://<user>.github.io/<repo>/evalue_mobile/`) in
   **Chrome** on the phone.
3. Menu (⋮) → **Add to Home screen / Install app**.
4. Launch from the icon. It now runs **offline** — no internet needed again.

> Pushing files to a branch only *stores* the code; flip the **Pages** switch so
> that branch is actually *published* as a website. On the free plan, Pages needs
> a **public** repo — but you can switch it back to private after installing and
> the app keeps working (it's already cached on the phone). You only need it
> public again to reinstall or pull a code update.

### Option 2 — Serve from your PC (testing / home Wi-Fi)
```bash
cd evalue_mobile
python3 -m http.server 8099
```
On the phone (same Wi-Fi) open `http://<PC-LAN-IP>:8099`. Some browsers restrict
PWA install to https — if so use Option 1, or a tunnel that provides https.

## Keeping phone & PC in sync

The data format is **identical** to the desktop `Evalue.json`:

- **Phone → PC:** Data tab → *Download Evalue.json* (or *Copy JSON*) → replace
  the file next to `Evalue_Beta_Phase.py`.
- **PC → Phone:** Data tab → *Import* → pick/paste your PC's `Evalue.json` →
  *Replace all* (or *Merge*).

The phone works fully offline on its own; syncing is only when you want the two
to match.
