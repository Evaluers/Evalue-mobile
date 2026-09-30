# Evalue — offline, encrypted freelancing & finance app (PWA + Android APK)

A phone-first, **fully offline** personal-finance app built around freelancing
income. It's an installable Progressive Web App — plain HTML/CSS/JS, **no server,
no build, no internet** once installed — and all your data is **encrypted on the
device behind a master password**.

It also ships as a **standalone Android APK** (`android/`): the same web app
wrapped in a permission-free, network-blocked WebView. Exports save straight to
your phone's Downloads folder and the file picker works for imports.

> The full reference is
> [`docs/Evalue_Documentation.odt`](docs/Evalue_Documentation.odt).

## Get the APK

Every push builds a debug APK via GitHub Actions (`.github/workflows/ci.yml`):

1. Open the repo's **Actions** tab → the latest **CI** run on your branch.
2. Download the artifact — it is named after its version and commit, e.g.
   **`Evalue-1.1-9f3c2ab`**, so two branches can never look alike — then unzip it.
3. Copy the `.apk` to your phone and install it (allow "install unknown apps"
   for your file manager when asked). It installs **over** the previous build and
   keeps your data — see [Signing](#signing--why-upgrades-keep-your-data).

The app asks for **no permissions** and never touches the network — it's the
bundled web app in a locked-down WebView, storing data in its own private app
space (separate from your browser; use Data → Export/Import to move data).

## What it does

- **🔒 Locked & encrypted** — a master password gates the app; the whole dataset
  is encrypted at rest with AES-GCM (key derived via PBKDF2). It re-locks every
  time you open it, and the password is never stored.
- **💼 Freelance earnings** — log freelance work in project folders. Enter
  **USD + a conversion rate** and it computes INR, your **partner split**,
  and the **30% tax / 50% invest / 20% personal** allocation. Mark a payment
  **Received** and it funds that month.
- **🎯 Budget & pools** — the received money drives a monthly budget (Food 33 /
  Travel 22 / Extra 45), a **buffer** that auto-covers overspend, an **emergency
  fund** (fills to a cap, overflow → investment), and an **investment** pot.
- **🔀 Modular pools (move money)** — tax, investment and emergency money isn't
  locked. Take it out and place it anywhere: into this month's budget (so bills
  get covered and the net position stays honest instead of negative), straight
  into one category, or into another pool. Moves are dated, saved with your
  data, and each can be deleted to put the money back.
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
│   └── app.js             ← UI + charts + lock flow (+ APK native bridges)
└── icons/                 ← app icons (192 / 512 / maskable)
android/                   ← APK wrapper: WebView activity + bridges, no deps
tests/                     ← Node test suite (finance engine + store E2E)
scripts/gen-icons.mjs             ← regenerates the launcher icons
scripts/gen-signing-key.sh        ← creates the ONE key the APKs are signed with
docs/                      ← Evalue_Documentation.odt + session notes
.github/workflows/ci.yml   ← tests + APK artifact on every push
```

`android/app/expected-signer.sha256` is the public fingerprint of that key and is
committed; the key itself lives outside the repo.

## Tests

Zero-dependency (Node's built-in runner):

```bash
npm test        # node --test "tests/**/*.test.mjs"
```
nThe engine tests are pure math; the store tests run the **real** `store.js` +
`crypto.js` inside a VM sandbox with in-memory localStorage — encryption,
persistence and CRUD are exercised for real, and nothing is ever written to
disk. Seed data (`tests/helpers/seed.js`) is a deterministic, realistic
stipend-month dataset generated only for the tests and dropped when they end.

## Run / install

A PWA needs a **secure context** (https or `localhost`) — required for both the
service worker and the Web Crypto used by the lock.

**GitHub Pages:** push the repo, enable **Pages** for the branch, open
`https://<user>.github.io/<repo>/evalue_mobile/` in Chrome on the phone, then
**Add to Home screen / Install app**. It then runs fully offline; you set a
password on first open and unlock with it each time.

> Pages needs a **public** repo to publish on the free plan — you can switch it
> private again after installing (the app is already cached on the phone).

**Local test (PWA in a browser):**
```bash
cd evalue_mobile
python3 -m http.server 8099   # then open http://localhost:8099
```

## Building the APK locally

Requires JDK 17 + the Android SDK; no Gradle wrapper is committed.

```bash
cd android
gradle assembleDebug          # output: app/build/outputs/apk/debug/app-debug.apk
```

CI does exactly this (with `gradle/actions/setup-gradle`) and uploads the APK
as an artifact on every push. If `android/keystore.properties` exists (written by
`gen-signing-key.sh` below) your local build is signed with the same stable key
as CI's, so it also upgrades in place.

## Signing — why upgrades keep your data

Android installs a new APK **over** an existing app only when both carry the
**same signature**. Gradle's built-in debug key is regenerated from scratch on
every CI runner, so every build used to arrive with a different signature — and
the only way to install it was to uninstall first, which deletes the app's
private storage, i.e. **the entire dataset**, because everything lives in the
WebView's `localStorage`.

Evalue is signed with **one stable key**, generated once:

```bash
bash scripts/gen-signing-key.sh
```

It writes the keystore and a secrets sheet **outside the repo**
(`$HOME/.evalue-signing/`), a gitignored `android/keystore.properties` so local
builds use the same key, and the public fingerprint
`android/app/expected-signer.sha256`, which **is** committed. Then add the two
repository secrets it lists under *Settings → Secrets and variables → Actions*,
or:

```bash
sed -n '2p' ~/.evalue-signing/github-secrets.txt | gh secret set EVALUE_KEYSTORE_BASE64
sed -n '5p' ~/.evalue-signing/github-secrets.txt | gh secret set EVALUE_KEYSTORE_PASSWORD
```

CI decodes the key, runs `gradle verifySigningKey` — comparing the keystore
against the committed fingerprint and **failing the build** on a mismatch — and
then reads the signature back out of the finished APK with `apksigner` to prove
the artifact really carries it. If the secret is absent (a fork's PR, or before
setup) the build still succeeds, but the log and the run summary say plainly that
the APK cannot upgrade in place.

> **Back up the keystore.** Lose it and no future APK can ever upgrade an
> installed app in place again. And **one uninstall is still needed once**: the
> APK already on your phone was signed with a throwaway key — Data → Export
> first, then uninstall → install the next build → Import. Every upgrade after
> that is in place, with the data kept.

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
