# Five-section layout: Home / Expenses / Projects / Income / Data

## Context

With the freelance work stopped (income is now a college stipend), the app's
three-tab structure — where one "Add" tab mixed expenses, projects, and budgets
behind a segmented toggle — no longer matches how the app is actually used.
This PR restructures the navigation around **what each part of your money is**,
and settles the plan for the bike/EMI situation before it gets built.

This is **step 1 of 3** agreed in discussion: structure first. The Income
sources card and the bike/EMI/assets work are planned follow-ups on this same
branch (see "Next steps").

## What changed

### Navigation: 3 tabs → 5 tabs

| Tab | Contents |
|---|---|
| 📊 **Home** | Overview only: KPI cards, budget & pools, net-position chart |
| ➖ **Expenses** | Day list (add/review/delete days) **+ all five spending graphs**, moved off the dashboard |
| 💼 **Projects** | Freelance module: earnings summary card + project list/detail (work log, allocation) |
| 💰 **Income** | This month's budget panel, manual override, month notes + auto-log. (Income *sources* card comes next step.) |
| 🗂 **Data** | Backup/export/import/emergency settings — unchanged |

- The **Add tab is dissolved**: expense adding happens inside Expenses (open a
  day → add), project adding inside Projects.
- `switchView` now refreshes **every** section on entry (day list, project list
  + earnings, budget panel, data panel), instead of only the dashboard.
- Back buttons (day detail, project detail) return to their own sections; the
  app boots onto Home.

### Mechanics

- `index.html` rewritten to five `<section>` views with the new bottom nav.
- `js/app.js`: removed the Add-tab machinery (`setAddMode`, `addMode`,
  `#addToggle` wiring); back-navigation retargeted.
- `sw.js`: cache bumped to `evalue-v29` so installed PWAs pick up the new shell.

## The bike/EMI plan (decided here, built next)

The bike was bought from invested freelance money, on EMI — logging it as one
expense would nuke a month's graphs and misrepresent spending. Agreed approach
for the next step on this branch:

1. **Invest-withdrawal entry** so the invest pot stays honest without touching
   history.
2. **Assets list** (name, value, funded-from) shown on Home — wealth held, not
   money lost.
3. **EMI auto-logged into Extra** on its debit day each month — the only
   genuine cash outflow; the bike's true cost (interest) emerges over the EMIs.

## Verification

- [x] `npm test` — 26/26 passing (no engine/store changes in this PR)
- [x] `node --check` clean on `app.js`
- [x] Booted in a live browser against a local server: lock screen, password
  setup, and section rendering verified; no console errors from the app itself
- [ ] CI green on this push (APK artifact will contain the new layout)

## Next steps (same branch, follow-up commits)

1. **Income section**: stipend source card (amount + received day) feeding the
   monthly budget; schema designed for multiple future income sources (to be
   documented as future scope).
2. **Bike/EMI + assets** per the plan above.
