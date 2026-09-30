# feat(finance): movable tax & investment pools (modular fund distribution)

## Context

Tax and Investment were one-way buckets. Money accrued into them and **could
never come back out**, which produced a real bookkeeping failure:

> *"It turns out I didn't have to pay taxes, and the investment money I had to use
> to pay bills — so clearly I can't have my current tally in negative because a
> defined amount of funds aren't movable."*

Two root causes, both in the money engine:

1. **`taxTotal` / `investTotal` had no debit path at all.** `compute()` accrued
   them as a single up-front sum before the month loop, and nothing anywhere
   subtracted from them:

   ```js
   for (const mk of Object.keys(investBaseM)) investTotal += investBaseM[mk];
   for (const mk of Object.keys(taxM)) taxTotal += taxM[mk];
   ```

2. **Only budget + buffer count as "available".** The *Net saved* KPI is
   `Σ(budgetPool + bufferPool) − spend`, and those pools are 25% + 25% of the
   month's Personal slice. Money sitting in Tax/Investment is invisible to that
   figure, so a bill paid out of a well-funded investment pot still read as pure
   overspend against a tiny budget.

Reproduced before any change — ₹10,000 received, ₹6,000 of Extra bills logged:

| Pool | Amount |
|---|---|
| Tax reserve | ₹3,000 |
| Investment | ₹5,000 |
| This month's budget + buffer | ₹500 + ₹500 |
| **Net saved** | **−₹5,000** |
| Debt carried to next month | ₹4,000 |

The money existed. The app had no way to move it.

## Scope & base

This describes the two commits from 30 September — the feature and its session
log:

| Commit | |
|---|---|
| `ad71792` | `feat(finance): make the tax & investment pools movable` |
| `8ebb45d` | `docs: session log for 2026-09-30 (movable pools)` |

If the PR is opened as `feat/launcher-logo → develop`, the diff also carries the
earlier APK/launcher-icon work (`22ba9ea … 64b08cc`), which is documented
separately in `docs/pr-apk-robust-boot.md`. Recommended sequence: land that APK
work first, then this change on top of it — the two touch disjoint files
(`android/`, `scripts/` vs `evalue_mobile/`), so there is no conflict either way.

## What changed

### 1. A dated transfers ledger (the data model)

```
data.transfers = [ { id, date, from, to, amount, note } ]
data.nextTransferId
```

- **Out of** (`MOVE_FROM`): `Tax`, `Invest`, `Emergency`.
- **Into** (`MOVE_TO`): `Budget` (this month's pool), `Food` / `Travel` / `Extra`
  (one category's cap), `Emergency`, `Invest`, `Tax`.
- **Validated**: real `DD/MM/YYYY` date, `from` ≠ `to`, amount > 0, known
  direction. Legacy datasets and old backups normalise to an empty ledger, and
  ids are backfilled for rows that arrive without one.
- **Merge-safe**: importing a backup appends moves and skips exact duplicates, so
  re-importing the same file never doubles the ledger or collides ids.

### 2. The engine applies moves chronologically

Transfers are grouped by the month of their date and applied **as that month
opens**, in `compute()`:

- The month's own Tax/Invest accrual lands **first**, so money received this
  month is movable the same month.
- Each move is **clamped** to what its source pool holds at that point — a move
  can never invent money. A requested-but-unfundable move applies ₹0 and is
  reported as such instead of being silently dropped.
- **Into the budget:** joins that month's pool, so it raises the caps (split
  Food 33 / Travel 22 / Extra 45, or a single category when that was the
  destination) and therefore **counts as available** — which is the fix for the
  negative tally. In auto months it can also clear carried debt first.
- **Into one category:** raises just that cap, so a bill can be pointed at Extra.
- **Into emergency:** obeys the cap; anything over it spills into Investment, the
  same rule as the monthly inflow.
- **Into another pool:** plain balance move (e.g. Tax → Invest).
- Internal refactor to make this possible: base Tax/Investment accrual moved
  *inside* the month loop (final totals are identical without transfers).
- `perMonth[]` now exposes `transferIn`, `transferOut`, `inBudget`, `inCat` and
  the applied `transfers[]` for the UI and for tests.
- Transfer-only months are included in the month list, so a move lands even in a
  month with no earnings or spending.

### 3. UI — Income → "🔀 Move money between pools"

- Live balances: Tax reserve · Investment · Emergency (with cap) · this month's
  budget, each marked `movable` where it applies.
- A dated form (From / To / amount / why-note) and the move list, newest first,
  showing the applied amount whenever a request had to be clamped
  ("₹2,000 of ₹5,000"), with a `delete` that returns the money to its source.
- The dashboard advertises it: the Invested KPI reads *invest pot · movable*, and
  the pools summary gains *Moved in* / *Moved out* tiles, with a hint pointing at
  **Income → Move money**.
- The transfer handler refreshes only its card and the budget box — **not** the
  whole dashboard. Calling `render()` there made the "Budget breach" popup open
  mid-move; the dashboard is the right place for that warning, not the form you
  are using to fix the overspend.
- Snapshot mode (`dataUpTo`) filters the ledger by month, so a completed-month
  snapshot only sees the moves that had happened by then.

## Files changed

| File | Δ | Change |
|---|---|---|
| `evalue_mobile/js/finance.js` | +74 / −7 | Chronological transfer application; per-month transfer fields |
| `evalue_mobile/js/store.js` | +67 / −2 | Ledger normalisation, `listTransfers` / `addTransfer` / `deleteTransfer`, merge-dedupe, pool constants |
| `evalue_mobile/js/app.js` | +99 / −5 | Move-money card logic, applied-amount lookup, snapshot filter, tile/hint updates, wiring |
| `evalue_mobile/index.html` | +26 / −3 | The Move-money card + pools-card hint |
| `evalue_mobile/sw.js` | +1 / −1 | `CACHE_VERSION` v29 → **v30** |
| `tests/finance.test.mjs` | +83 | 5 engine cases |
| `tests/store.test.mjs` | +59 | 3 store cases |
| `docs/build_docs.py` | +33 / −3 | Schema, section 7.7, nav/KPI/pools tables |
| `docs/Evalue_Documentation.odt` | 19,305 → 20,177 B | Regenerated from the above |
| `README.md` | +5 | "Modular pools (move money)" bullet |
| `docs/2026-09-30.md` | new, 261 lines | Session log |

## Verification

- [x] `npm test` — **34/34 passing** (26 before, +8 new).
- [x] New engine cases pin the semantics: tax→budget lifts the tally and covers
      the overspend; clamping to the source balance; emergency cap-spill to
      Investment; transfer-only months appear and carry their effect; a move
      cannot draw on money that has not accrued yet.
- [x] New store cases pin: validation, rounding, persistence through
      lock/unlock, delete; import/merge never duplicating a move or colliding
      ids; legacy data normalising to an empty ledger.
- [x] All 26 pre-existing tests still pass — i.e. **zero behaviour change for
      anyone who creates no transfers**, despite the accrual refactor.
- [x] `node --check` clean on `app.js`, `finance.js`, `store.js`.
- [x] Live browser run (local static server, real Chromium, real Web-Crypto
      encryption), reproducing the reported symptom and then fixing it:
      - ₹10,000 received + ₹6,000 bill → Net saved **−₹5,000**, debt ₹4,000.
      - Tax ₹3,000 → budget: Tax ₹0, budget ₹3,500, net **−₹2,000**, debt ₹1,000.
      - Investment ₹5,000 → budget: net **+₹3,000**, debt **₹0**, emergency keeps
        its ₹1,000 inflow (no rescue triggered).
      - Reload → re-lock → unlock with the password: both moves persisted and
        recomputed identically (encryption round-trip proven, not assumed).
      - Delete one move: Investment back to ₹5,000, net back to −₹2,000, list down
        to one row.
      - Console + network logs clean: no errors, no failed requests.
- [x] `python docs/build_docs.py` regenerates the `.odt` successfully.

## Risk & compatibility

- **Additive data change.** `transfers` / `nextTransferId` are new keys;
  `_normalise()` defaults them, so every existing backup, export and seeded
  install keeps working untouched.
- **Forward compatibility caveat:** a backup taken *with* transfers still imports
  into an older build without crashing, but that build ignores the ledger — the
  money looks locked again. Nothing is destroyed; the moves simply stop having an
  effect. Upgrading restores them.
- **Service-worker bump is mandatory here.** The shell is cache-first, so without
  `CACHE_VERSION` v30 an installed PWA (and the APK's WebView) would keep serving
  the old `app.js` / `index.html` forever. Users must close/reopen the app once.
- **No new permissions, no network, still fully offline.** No `android/` change
  in this PR.
- **Performance:** transfers are applied once per month in the existing
  chronological pass, so the engine stays O(months + moves).
- **UI-only caveat:** the emergency fund can only be drawn on as it stood when the
  month *opened* (this month's inflow arrives later in the month's cash flow), so
  a same-month emergency→budget move may be clamped below the headline balance.
  Deterministic and conservative; documented in the reference doc.

## Deliberately not in this PR

- **Tap-to-move from the dashboard tiles** (open the form pre-filled with that
  pool as the source) — the obvious next discoverability win.
- **A "no tax this year" switch** to route the 30% slice at the source instead of
  a manual move each month.
- **An accounting invariant test** (`every pool + every spend === every rupee
  received`) over the seed dataset and randomised transfer sequences.
- **Stale nav wording in `build_docs.py` section 4** ("three destinations… the
  Add destination has a three-way toggle", rows named `Add -> Earned` /
  `Add -> Expense`) predates the current five-tab bar. There are several such
  references, so it deserves its own careful pass rather than a partial edit
  buried in a feature PR.
- **The stale `saved_section` comment** in `tests/helpers/seed.js` claiming the
  engine reads it as the month's fund (it does not).

## Reviewer notes

To see it locally:

```bash
cd evalue_mobile && python -m http.server 8099   # open http://localhost:8099
```

then create a password → **Projects → + New** → add a row with `My Share 10000`
and status **Received** → log a ₹6,000 **Extra** expense → the dashboard shows a
negative Net saved → **Income → Move money**, take ₹3,000 from *Tax reserve* into
*This month's budget* and watch the tally recover; then take ₹5,000 from
*Investment* to clear it completely.
