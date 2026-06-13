#!/usr/bin/env python3
"""
build_docs.py — generates Evalue_Documentation.odt (OpenDocument Text) with NO
external dependencies. An .odt is just a ZIP of XML parts, so we build it by hand.
Open the result in LibreOffice Writer / Google Docs / Word.

Run:  python3 docs/build_docs.py
"""
import html
import re
import zipfile
import os

parts = []  # accumulates the document body XML

# ---------------------------------------------------------------------------
# Inline / block helpers  (Markdown-ish: `code`, **bold**)
# ---------------------------------------------------------------------------
def esc(s):
    return html.escape(s, quote=False)

_INLINE = re.compile(r'`([^`]+)`|\*\*([^*]+)\*\*')

def inline(s):
    out, pos = [], 0
    for m in _INLINE.finditer(s):
        out.append(esc(s[pos:m.start()]))
        if m.group(1) is not None:
            out.append(f'<text:span text:style-name="Mono">{esc(m.group(1))}</text:span>')
        else:
            out.append(f'<text:span text:style-name="Bold">{esc(m.group(2))}</text:span>')
        pos = m.end()
    out.append(esc(s[pos:]))
    return ''.join(out)

def title(t):
    parts.append(f'<text:p text:style-name="DocTitle">{esc(t)}</text:p>')

def subtitle(t):
    parts.append(f'<text:p text:style-name="DocSubtitle">{esc(t)}</text:p>')

def h(level, t):
    parts.append(f'<text:h text:style-name="Heading_20_{level}" '
                 f'text:outline-level="{level}">{inline(t)}</text:h>')

def p(t, style="Standard"):
    parts.append(f'<text:p text:style-name="{style}">{inline(t)}</text:p>')

def spacer():
    parts.append('<text:p text:style-name="Standard"/>')

def _code_line(line):
    line = line.replace('\t', '    ')
    out, j, n = [], 0, len(line)
    while j < n:
        if line[j] == ' ':
            k = j
            while k < n and line[k] == ' ':
                k += 1
            run = k - j
            out.append(' ' if run == 1 else f'<text:s text:c="{run}"/>')
            j = k
        else:
            k = j
            while k < n and line[k] != ' ':
                k += 1
            out.append(esc(line[j:k]))
            j = k
    return ''.join(out)

def code(block):
    for line in block.split('\n'):
        if line == '':
            parts.append('<text:p text:style-name="Code"/>')
        else:
            parts.append(f'<text:p text:style-name="Code">{_code_line(line)}</text:p>')

def bullets(items):
    parts.append('<text:list text:style-name="Bullets">')
    for it in items:
        parts.append('<text:list-item>'
                     f'<text:p text:style-name="ListItem">{inline(it)}</text:p>'
                     '</text:list-item>')
    parts.append('</text:list>')

def numbers(items):
    parts.append('<text:list text:style-name="Numbers">')
    for it in items:
        parts.append('<text:list-item>'
                     f'<text:p text:style-name="ListItem">{inline(it)}</text:p>'
                     '</text:list-item>')
    parts.append('</text:list>')

_tbl_count = [0]

def table(headers, rows):
    _tbl_count[0] += 1
    name = f"T{_tbl_count[0]}"
    ncol = len(headers)
    parts.append(f'<table:table table:name="{name}" table:style-name="Tbl">')
    for _ in range(ncol):
        parts.append('<table:table-column table:style-name="Tbl.col"/>')
    parts.append('<table:table-row>')
    for hd in headers:
        parts.append('<table:table-cell table:style-name="Tbl.hcell" office:value-type="string">'
                     f'<text:p text:style-name="TblHead">{inline(hd)}</text:p></table:table-cell>')
    parts.append('</table:table-row>')
    for row in rows:
        parts.append('<table:table-row>')
        for cell in row:
            parts.append('<table:table-cell table:style-name="Tbl.cell" office:value-type="string">'
                         f'<text:p text:style-name="TblCell">{inline(cell)}</text:p></table:table-cell>')
        parts.append('</table:table-row>')
    parts.append('</table:table>')

def pagebreak():
    parts.append('<text:p text:style-name="PageBreak"/>')

# ===========================================================================
#  DOCUMENT CONTENT
# ===========================================================================
title("Evalue — Personal Finance Tracker")
subtitle("Complete project documentation · CLI engine + Desktop dashboard + Offline mobile PWA · 2026-06-13")

p("This document is the single, complete reference for the Evalue project. It covers what "
  "Evalue is, the data it stores, the original command-line program down to each method and "
  "magic number, the two interfaces built on top of it (a desktop web dashboard and a fully "
  "offline installable phone app), the visual analytics, the logo, every test that was run "
  "with its result, how to deploy and use everything, the known limitations, and where the "
  "project can go next. Where numbers appear, they are computed from the live data file as "
  "of 2026-06-13.")

# ---- Contents ----
h(1, "Contents")
numbers([
    "Overview (what Evalue is, in one minute)",
    "The three components (one data file, three faces)",
    "The data model — Evalue.json schema",
    "The current dataset — every statistic",
    "The original CLI application (Evalue_Beta_Phase.py)",
    "The savings logic, explained exactly",
    "The desktop web dashboard (evalue_server.py + dashboard.html)",
    "The offline mobile app (evalue_mobile/ — a PWA)",
    "The analytics charts — what each shows and how it is computed",
    "The logo — design and generation",
    "Keeping phone and PC in sync",
    "Testing — what was checked, how, and the results",
    "Deployment (GitHub Pages, public/private, install)",
    "Usage guides (CLI, dashboard, mobile)",
    "Edge cases & gotchas",
    "Known limitations & the 'unoptimized backend'",
    "Roadmap & future plans",
    "Glossary",
    "Appendix A — full file tree & sizes",
    "Appendix B — useful commands",
    "Appendix C — colour palette & design tokens",
    "Appendix D — complete reference (CLI methods, HTTP endpoints, JS functions)",
])

# ===========================================================================
pagebreak()
h(1, "1. Overview (what Evalue is, in one minute)")
p("Evalue is a personal finance tracker that Deepaansh built to answer a simple question: "
  "**how much do I spend, on what, and how much do I actually save each month?** It tracks "
  "day-by-day spending across three categories — **Food**, **Travel** and **Extra** — "
  "compares it against a monthly budget (an 'allotment'), and records a per-month saved "
  "figure so the trend over time is visible.")
p("The original program is a Python command-line app that stores everything in a single JSON "
  "file (`Evalue.json`). On top of that same file, two visual interfaces were added:")
bullets([
    "**Desktop dashboard** — a local web page served by a tiny zero-dependency Python server; "
    "reads and writes the very same `Evalue.json`.",
    "**Mobile app** — a fully offline, installable Progressive Web App (PWA) that runs "
    "entirely in the phone's browser, stores its own copy of the data on the phone, and needs "
    "no server and no internet once installed.",
])
p("All three show the same numbers and use the same data shape, so they interoperate. The "
  "long-term vision (from the README) is to grow Evalue toward investment tracking and "
  "financial insights.")

# ===========================================================================
h(1, "2. The three components (one data file, three faces)")
table(
    ["Component", "What it is", "Where it runs", "Data source"],
    [
        ["CLI engine", "Evalue_Beta_Phase.py — the original menu-driven program", "Terminal (PC)", "Evalue.json (file)"],
        ["Desktop dashboard", "evalue_server.py + dashboard.html — charts + forms", "Local browser via Python server", "Evalue.json (same file)"],
        ["Mobile PWA", "evalue_mobile/ — installable offline app", "Phone browser / home-screen app", "Phone localStorage (own copy)"],
    ],
)
p("The CLI and the desktop dashboard share the **exact same file** on disk, so edits in one "
  "are visible to the other. The mobile app keeps an **independent copy** in the phone's "
  "storage (because a phone cannot read a file on your PC); the two are bridged on demand "
  "with Export / Import, which use the identical JSON format. See section 11.")

# ===========================================================================
h(1, "3. The data model — Evalue.json schema")
p("Everything Evalue knows lives in one JSON object with exactly three top-level keys:")
code(
"""{
  "data_by_date": {
    "DD/MM/YYYY": { "Food": [<amounts>], "Travel": [<amounts>], "Extra": [<amounts>] },
    ...
  },
  "monthly_allotment": {
    "MM/YYYY": { "Food": <int>, "Travel": <int>, "Extra": <int> },
    ...
  },
  "saved_section": {
    "MM/YYYY": <number>,   // net saved figure committed for that month
    ...
  }
}""")
table(
    ["Key", "Shape", "Meaning"],
    [
        ["data_by_date", "date -> { category -> list of numbers }",
         "Every individual expense, filed under its day and category. A day holds three lists."],
        ["monthly_allotment", "month -> { category -> integer }",
         "The budget set for each category for that month (the 'allowance')."],
        ["saved_section", "month -> number",
         "The saved/overspent figure committed at month-end (can be negative)."],
    ],
)
bullets([
    "**Date key format is `DD/MM/YYYY`** (e.g. `16/11/2025`). Day-level granularity.",
    "**Month key format is `MM/YYYY`** (e.g. `11/2025`). Used by allotment and savings.",
    "**Amounts are plain numbers** in rupees; a category with no spend that day is an empty list `[]`.",
    "**Multiple expenses per category per day** are simply appended to the list — order is "
    "insertion order, which is what lets delete-by-index work in the CLI.",
])

# ===========================================================================
pagebreak()
h(1, "4. The current dataset — every statistic")
p("Computed directly from `Evalue.json` on 2026-06-13. The file spans **01/03/2025 to "
  "16/11/2025**, which is **158 distinct days** holding **429 individual expense entries** "
  "that total **Rs.20,456.00** — an average of **Rs.129.47 per tracked day**.")

h(2, "4.1 Spend by category (all time)")
table(
    ["Category", "Total spent", "Transactions", "Avg / transaction", "Share of total"],
    [
        ["Food",   "Rs.9,475.50", "130", "Rs.72.89",  "46.3%"],
        ["Travel", "Rs.5,024.50", "247", "Rs.20.34",  "24.6%"],
        ["Extra",  "Rs.5,956.00", "52",  "Rs.114.54", "29.1%"],
        ["TOTAL",  "Rs.20,456.00", "429", "Rs.47.68", "100%"],
    ],
)
p("Reading: Travel is the most frequent (many small fares, ~Rs.20 each), while Extra is the "
  "least frequent but the largest per hit (~Rs.115). Food is the single biggest bucket overall.")

h(2, "4.2 Spend by month and category")
table(
    ["Month", "Food", "Travel", "Extra", "Month total"],
    [
        ["03/2025", "741.5",  "676.5", "748.0",  "2,166.0"],
        ["04/2025", "815.0",  "906.5", "666.0",  "2,387.5"],
        ["05/2025", "635.0",  "145.0", "4.0",    "784.0"],
        ["06/2025", "1,005.6","287.5", "936.0",  "2,229.1"],
        ["07/2025", "3,362.0","670.5", "188.0",  "4,220.5"],
        ["08/2025", "1,015.0","749.5", "2,973.0","4,737.5"],
        ["09/2025", "551.0",  "702.0", "219.0",  "1,472.0"],
        ["10/2025", "764.0",  "439.0", "190.0",  "1,393.0"],
        ["11/2025", "586.4",  "448.0", "32.0",   "1,066.4"],
    ],
)
p("Note 11/2025 is a partial month (data ends 16/11/2025). The two spike months are 07/2025 "
  "(a Food spike) and 08/2025 (an Extra spike).")

h(2, "4.3 Monthly allotment (budget)")
table(
    ["Month", "Food", "Travel", "Extra", "Budget total"],
    [
        ["03/2025 – 07/2025", "460", "540", "400", "1,400"],
        ["08/2025 – 11/2025", "500", "750", "0",   "1,250"],
    ],
)
p("The budget changed from 08/2025 onward: Food and Travel were raised, and the Extra budget "
  "was set to 0 (Extra spending after that is treated as fully over-budget).")

h(2, "4.4 Saved section (committed month-end figures)")
table(
    ["Month", "Saved (Rs)", "", "Month", "Saved (Rs)"],
    [
        ["03/2025", "-166.0",  "", "08/2025", "-2,652.5"],
        ["04/2025", "-357.5",  "", "09/2025", "1,028.0"],
        ["05/2025", "1,216.0", "", "10/2025", "1,107.0"],
        ["06/2025", "-229.1",  "", "Sum of all", "-2,089.6"],
        ["07/2025", "-2,035.5","", "", ""],
    ],
)
p("These are **point-in-time snapshots** committed at each month-end (see section 6), not "
  "values re-derived live — which is why they will not always equal a fresh calculation from "
  "today's data. The running total stands at **-Rs.2,089.60** (net overspent across the "
  "period), driven mainly by 07/2025 and 08/2025.")

h(2, "4.5 Biggest single days")
table(
    ["Date", "Total spent that day"],
    [
        ["05/08/2025", "Rs.2,316.5"],
        ["10/06/2025", "Rs.1,210.0"],
        ["04/08/2025", "Rs.975.0"],
        ["09/07/2025", "Rs.895.0"],
        ["17/07/2025", "Rs.520.0"],
    ],
)

# ===========================================================================
pagebreak()
h(1, "5. The original CLI application (Evalue_Beta_Phase.py)")
p("A single 420-line Python file, one class `Evalue`, no third-party dependencies (only "
  "`json`, `os`, `datetime`). It is menu-driven in the terminal. This section walks every "
  "method.")

h(2, "5.1 Construction & loading")
p("`__init__` sets `self.filename = \"Evalue.json\"` and three in-memory dicts "
  "(`data_by_date`, `monthly_allotment`, `saved_section`). If the file exists it is loaded; "
  "if the stored `saved_section` is somehow not a dict, it is reset to an empty dict with a "
  "warning. Two cursors, `current_date` and `specific_day`, track context during a session.")

h(2, "5.2 The main menu loop")
p("At the bottom of the file, `if __name__ == \"__main__\"` greets the user by time of day "
  "(Morning / Afternoon / Evening) and loops asking for input:")
bullets([
    "A **date** in `DD/MM/YYYY` -> validates it, calls `Listing(date)` then `Expenses(date)`.",
    "**`LogOut`** -> optionally prints a monthly summary, then exits.",
    "A **confidential delete code** (see 5.8) -> wipes all data after confirmation.",
    "Anything else -> 'Invalid date format' and loops again.",
])

h(2, "5.3 Listing & the monthly hook")
p("`Listing(date)` ensures the day exists in `data_by_date` (creating "
  "`{Food:[], Travel:[], Extra:[]}` if new), sets it as the current day, then calls "
  "`monthly_allowance()`. That hook does two date-driven jobs:")
bullets([
    "**On the 1st of a month** — if no allotment exists for that `MM/YYYY`, it prompts you to "
    "type the Food/Travel/Extra budget and saves it.",
    "**On the last day of a month** (30 for Apr/Jun/Sep/Nov, 31 for Jan/Mar/May/Jul/Aug/Oct/"
    "Dec) — it triggers the month-end savings routine `saved_amount()`.",
])
p("Minute detail / quirk: this last-day branch does **not** list February, so a 28/29 Feb "
  "month-end is not auto-triggered here (the savings routine itself does handle Feb when "
  "called directly — see 6). This is one of the rough edges noted in section 16.")

h(2, "5.4 Expense management")
p("`Expenses()` shows a 4-item menu: Add, Delete, Display, Return.")
bullets([
    "**`add_expense`** — asks for a category (input is `.strip().capitalize()`, so `food`, "
    "`FOOD`, ` food ` all become `Food`); type `Exit` to stop. Within a category you enter "
    "amounts one at a time until you type `Done`. **Every single amount is saved to disk "
    "immediately** via `save_data()` (safe, but lots of writes — see 'unoptimized backend').",
    "**`delete_expense`** — pick a category, see the current expenses with their indices, "
    "delete by index until you type `all done`. Invalid indices are caught.",
    "**`display_expense`** — a 6-item view menu: Current Day, Specific Day, Overall Summary, "
    "Full Database, Saved Amounts, Exit. Day names are derived with `datetime.strptime`. The "
    "Saved-Amounts view accepts the keyword `sum` to total the committed savings.",
])
p("`display_category(category)` is a small helper that prints one category's list for the "
  "current day (used after a deletion to show the updated list).")

h(2, "5.5 Persistence")
p("`save_data()` writes the three dicts back to `Evalue.json` with `json.dump`. "
  "`export_data()` pretty-prints the entire database to the terminal for manual copying. "
  "`delete_all_data()` clears all three dicts after a confidential confirmation code matches.")

# ===========================================================================
h(1, "6. The savings logic, explained exactly")
p("This is the most intricate part of the program, spread across three methods.")
h(2, "6.1 monthly_tally(month_key)")
p("Sums all expenses per category for a given `MM/YYYY` by scanning every dated entry and "
  "matching its `month/year`. Returns `{Food, Travel, Extra}` totals for that month.")
h(2, "6.2 saved_amount(month_key)")
p("Prints a per-category table of **Spent vs Allowance vs Residue** (`allowance - spent`) for "
  "the month, then calls `saved_money()` to compute and possibly commit the saved figure.")
h(2, "6.3 saved_money(month_key) — the formula")
p("A fixed monthly reference pool is hard-coded as `tally_amount = 2500`. The method then "
  "computes, summed across the three categories:")
code(
"""basic_allowed = Food_budget + Travel_budget + Extra_budget   # total budget
basic_spent   = Food_spent  + Travel_spent  + Extra_spent     # total spent
saved         = basic_allowed - basic_spent                   # under/over budget

kitna_save_karra_2 = tally_amount - basic_allowed   # 2500 - total budget   (stable)
kitna_save_karra_3 = kitna_save_karra_2 + saved     # = 2500 - basic_spent""")
p("So algebraically the committed figure simplifies to **2500 minus the total spent that "
  "month**. Intuitively: 2500 is treated as the month's pool, and whatever is not spent is "
  "'saved' (and can go negative if you spend more than 2500).")
p("**When it commits** to `saved_section[month]`:")
bullets([
    "If you answer **`yes`** to the `Month End? (Manual Overriding)` prompt — manual commit.",
    "Or automatically if the current day is the **last day of the month** (this branch DOES "
    "include Feb 28/29).",
    "Otherwise it stores a **temporary** figure the first time only, and reports it as "
    "provisional without overwriting a previously committed value.",
])
p("Important nuance: because a month can be committed mid-stream (manual `yes`) or at "
  "month-end with only the data entered **so far**, the stored `saved_section` numbers are "
  "historical snapshots. They will not always match `2500 - (today's recomputed spend)` if "
  "expenses were added after the commit. This is by design of how the original program ran, "
  "and it is why the dashboards display `saved_section` as-is rather than recomputing it.")

# ===========================================================================
pagebreak()
h(1, "7. The desktop web dashboard (evalue_server.py + dashboard.html)")
p("Goal: turn the terminal app into a visual dashboard without changing the data or adding "
  "dependencies. It uses **only the Python standard library** (Flask / Streamlit are not "
  "installed and are not needed).")
h(2, "7.1 Architecture")
bullets([
    "**evalue_server.py** — a `ThreadingHTTPServer` (from `http.server`) that serves the "
    "dashboard and a tiny JSON API. It reads from and writes to the **same `Evalue.json`** the "
    "CLI uses, reading fresh from disk on every request so it never clobbers CLI edits.",
    "**dashboard.html** — a single self-contained page (HTML + CSS + JavaScript) that draws "
    "the charts with Chart.js (loaded from a CDN in this desktop version) and posts changes "
    "back to the API.",
    "When serving the page, the server **injects the current data** as a JavaScript global so "
    "the page renders instantly with no fetch round-trip.",
])
h(2, "7.2 HTTP endpoints")
table(
    ["Method & path", "Body", "Action"],
    [
        ["GET /", "—", "Serve dashboard.html with data pre-injected"],
        ["GET /api/data", "—", "Return the full JSON state"],
        ["POST /api/expense", "{date, category, amount}", "Append one expense (validates date/category/amount)"],
        ["POST /api/expense/delete", "{date, category, index}", "Remove one expense by index"],
        ["POST /api/allotment", "{month, Food, Travel, Extra}", "Set a month's budget"],
    ],
)
p("Validation mirrors the CLI's rules: dates must be a real `DD/MM/YYYY`, category must be "
  "Food/Travel/Extra, amounts must be > 0, months must be `MM/YYYY`. Errors return HTTP 400 "
  "with a message; the page shows it as a toast.")
h(2, "7.3 Running it")
code(
"""cd Evalue
python3 evalue_server.py          # default port 8000
# or choose a port:
python3 evalue_server.py 8077
# then open http://localhost:8000""")
p("The console prints the URL and the absolute path of the data file it is editing.")

# ===========================================================================
pagebreak()
h(1, "8. The offline mobile app (evalue_mobile/ — a PWA)")
p("The desktop dashboard cannot run on a phone (it needs the Python server and pulls Chart.js "
  "from a CDN). The mobile version solves this by being a **Progressive Web App**: a static "
  "site that installs to the home screen and runs fully offline, modelled on the same pattern "
  "as the Vault password-manager mobile app.")

h(2, "8.1 Why a PWA")
bullets([
    "**No server** — it is just files the browser runs.",
    "**No internet after first load** — a service worker caches the whole app on the phone.",
    "**Installable** — 'Add to Home screen' gives it an icon and a full-screen, app-like shell.",
    "**Self-contained** — Chart.js and the font are bundled locally, so the app makes **zero "
    "external network calls** (verified — see section 12).",
])

h(2, "8.2 File layout")
code(
"""evalue_mobile/                    (~392 KB total)
├── index.html             ← the whole app: 3 tabs (Dashboard / Add / Data)
├── manifest.webmanifest   ← PWA metadata (name, icons, standalone, theme)
├── sw.js                  ← service worker → offline caching (cache 'evalue-v2')
├── css/
│   ├── fonts.css          ← @font-face for the bundled Inter font
│   └── style.css          ← mobile-first dark theme
├── fonts/
│   └── inter.woff2        ← self-hosted UI font (no Google Fonts call)
├── js/
│   ├── vendor/chart.umd.min.js  ← bundled Chart.js 4.4.1 (no CDN) ~204 KB
│   ├── seed.js            ← initial data snapshot (your 158 days)
│   ├── store.js           ← localStorage data layer (same schema as Evalue.json)
│   └── app.js             ← UI + charts controller
└── icons/
    ├── icon-192.png       ← home-screen icon
    ├── icon-512.png       ← large icon / splash
    └── icon-maskable-512.png  ← Android adaptive (safe-zone) icon""")

h(2, "8.3 How 'offline' actually works")
numbers([
    "On first load, `app.js` registers `sw.js`.",
    "The service worker's `install` step pre-caches all 13 assets into a named cache "
    "(`evalue-v2`).",
    "Every later request is served **cache-first**: if it is in the cache, the network is "
    "never touched. This is what makes it work with no internet.",
    "When you change a cached file, bumping `CACHE_VERSION` in `sw.js` makes the worker drop "
    "the old cache and re-fetch — that is why it was bumped to `evalue-v2` after the logo "
    "change.",
])

h(2, "8.4 store.js — the data layer")
p("Holds the same three-key object as `Evalue.json`, persisted in "
  "`localStorage['evalue_data']`. On first run it seeds from `js/seed.js`; after that "
  "localStorage is the source of truth. Public functions:")
table(
    ["Function", "What it does"],
    [
        ["init() / getData()", "Load (or seed) and return the in-memory data"],
        ["addExpense(date, category, amount)", "Validate + append one expense, persist"],
        ["deleteExpense(date, category, index)", "Remove one expense by index, persist"],
        ["setAllotment(month, F, T, E)", "Set a month's budget, persist"],
        ["setSaved(month, value)", "Set a month's saved figure, persist"],
        ["exportJSON()", "Serialise to the exact Evalue.json format"],
        ["importJSON(text, {merge})", "Load a file: replace everything, or merge (incoming wins)"],
        ["resetToSeed()", "Restore the bundled snapshot"],
        ["wipe()", "Erase all data on the phone"],
    ],
)

h(2, "8.5 app.js — the UI controller")
p("Wires up the three tabs, the range selector (All time / 3 months / This month), the "
  "category segmented control, the add/budget/delete forms, the export/import/reset buttons, "
  "and renders every chart. It also registers the service worker. All rendering is driven off "
  "the in-memory data returned by the store.")

h(2, "8.6 The three tabs")
table(
    ["Tab", "Contents"],
    [
        ["Dashboard", "4 KPI cards + 6 charts (see section 9). Honours the time-range selector."],
        ["Add", "Add-expense form, set-monthly-budget form, and a scrollable recent-entries "
                "list with per-row delete."],
        ["Data", "Install hint, Export (download Evalue.json / copy JSON), Import (file or "
                 "paste; Replace or Merge), and Reset-to-seed / Wipe."],
    ],
)

# ===========================================================================
pagebreak()
h(1, "9. The analytics charts — what each shows and how it is computed")
p("Both interfaces render the same set of charts (Chart.js). All aggregation happens in the "
  "browser from the raw `data_by_date`. Amounts are summed per day and per month as needed.")
table(
    ["Chart", "Type", "Shows", "Computed from"],
    [
        ["Spending over time", "Stacked bars + line",
         "Daily Food/Travel/Extra bars with a white total-spend trend line over them",
         "Per-day category sums"],
        ["Cumulative spend", "Area line",
         "Running total of money spent across the period",
         "Forward sum of daily totals"],
        ["Category split", "Doughnut",
         "Share of total spending by category",
         "All-time category totals"],
        ["Monthly savings", "Bars (green/red)",
         "Net saved (green) vs overspent (red) per month",
         "saved_section values"],
        ["Budget vs actual", "Grouped bars",
         "Monthly budget total vs actual spend total",
         "monthly_allotment vs per-month spend"],
        ["Spend by month & category", "Stacked bars",
         "Monthly totals broken into Food/Travel/Extra",
         "Per-month category sums"],
    ],
)
p("Four **KPI cards** sit above the charts: Total spent (with day count), Average per day "
  "(with the top category), Total saved (green/red), and Last month's saved figure. The "
  "time-range selector recomputes the date-based charts and KPIs for All time, the last 3 "
  "months, or the latest month; the month-based charts (savings, budget) always show the full "
  "history.")

# ===========================================================================
h(1, "10. The logo — design and generation")
p("The first icon used the Indian Rupee glyph (Rs. symbol), which felt generic. The logo was "
  "redesigned around the project's identity:")
bullets([
    "**A summation sign (the Greek capital Sigma) stands in for the 'E' of Evalue** — it "
    "evokes adding things up, which is exactly what a tracker does.",
    "**Two vertical bars drop from top to bottom through the right of the Sigma**, piercing "
    "the top and bottom strokes the way the vertical line pierces a dollar sign — signalling "
    "'money' without using a national currency symbol.",
    "**Colours:** white mark on the project's blue-to-purple gradient "
    "(`#6ea8ff` to `#b07cff`), matching the app's accent palette.",
])
p("Two artefacts were produced from the same geometry: an **inline SVG** placed in both "
  "headers (crisp at any size, no extra network request, works offline), and three **PNG "
  "icons** (192, 512 and a maskable 512 with extra safe-zone padding for Android) generated "
  "with Pillow for the installed-app icon. After the change the service-worker cache version "
  "was bumped so installed phones pick up the new icon.")

# ===========================================================================
pagebreak()
h(1, "11. Keeping phone and PC in sync")
p("The CLI and desktop dashboard edit the same file, so they are always in sync. The phone "
  "is different: it stores its own copy in localStorage, because a phone cannot read a file "
  "sitting on a powered-up (let alone powered-down) PC. The data format is **identical**, so "
  "moving data is a clean copy in either direction:")
bullets([
    "**Phone -> PC:** Data tab -> Download Evalue.json (or Copy JSON) -> replace the file next "
    "to `Evalue_Beta_Phase.py`.",
    "**PC -> Phone:** Data tab -> Import -> pick or paste your PC's `Evalue.json` -> Replace "
    "all (overwrite) or Merge (incoming day/month wins on conflict).",
])
p("Design stance: the phone is **self-sufficient** and always works offline; syncing is an "
  "occasional, deliberate action, not a dependency. A future one-tap sync over a private "
  "tunnel (e.g. Tailscale) or the same Wi-Fi is a natural next step (section 17).")

# ===========================================================================
h(1, "12. Testing — what was checked, how, and the results")
p("Each interface was exercised against the real data, and the offline guarantee was proven, "
  "not assumed. All checks passed; the original `Evalue.json` was backed up first and "
  "verified byte-for-byte identical afterwards.")

h(2, "12.1 Desktop dashboard / server")
table(
    ["Check", "Result"],
    [
        ["Server compiles & starts", "Pass"],
        ["GET / serves dashboard with injected data", "Pass (data marker present twice)"],
        ["GET /api/data returns 3 keys, 158 days", "Pass"],
        ["POST add expense appends correctly", "Pass (value present in returned data)"],
        ["POST with an invalid date (99/99/9999)", "Pass — rejected with HTTP 400 message"],
        ["POST delete removes the right index", "Pass"],
        ["Charts render in a real browser", "Pass — all charts drawn, KPI cards populated"],
        ["Data integrity after tests", "Restored to original; byte-for-byte identical"],
    ],
)

h(2, "12.2 Mobile PWA")
table(
    ["Check", "Result"],
    [
        ["JS syntax (store/app/seed) via node --check", "Pass"],
        ["All assets serve (index, chart.js, sw, manifest, font)", "HTTP 200"],
        ["Loads in a phone-sized browser (412 x 900)", "Pass — 6 charts, KPIs, bottom nav"],
        ["Console errors / warnings", "Zero"],
        ["Add expense persists to localStorage", "Pass — survived a reload (123.45 retained)"],
        ["Service worker registered & ready", "Pass"],
        ["Assets cached for offline", "13 of 13 cached in 'evalue-v2'"],
        ["Reload with the server KILLED", "Pass — app still loaded, all 6 charts rendered"],
        ["New Sigma logo renders in header", "Pass"],
    ],
)

h(2, "12.3 The offline proof, and the zero-external-calls proof")
p("Two results matter most. First, with the local server **shut down** (HTTP 000), reloading "
  "the page still loaded the full app from the service-worker cache and re-rendered every "
  "chart — that is genuine offline operation, not a cached screenshot. Second, a capture of "
  "**every network request** the page made showed all of them hitting the local origin only "
  "(index, css, fonts, chart.js, seed, store, app, manifest, icons) — **no CDN, no Google "
  "Fonts, no third party**. Nothing about your spending leaves the device.")

# ===========================================================================
pagebreak()
h(1, "13. Deployment (GitHub Pages, public/private, install)")
p("The desktop dashboard runs locally with Python and needs nothing deployed. The **mobile "
  "PWA** must be opened from a secure context (https or localhost) for the service worker and "
  "install to work. The recommended route mirrors the Vault app:")
h(2, "13.1 Pushing to a branch is NOT a running app")
p("Putting files on GitHub only stores the code; GitHub does not run `index.html` as a "
  "website, and raw file links will not register a service worker. Storage is not the same as "
  "a usable app.")
h(2, "13.2 GitHub Pages")
p("GitHub Pages is a free feature that serves the repo's static files as a real HTTPS site at "
  "`https://<user>.github.io/<repo>/`. Enable it: repo -> Settings -> Pages -> Source: Deploy "
  "from a branch -> pick the branch and `/ (root)` -> Save. Then open "
  "`https://<user>.github.io/<repo>/evalue_mobile/` on the phone.")
h(2, "13.3 Public / private and installing")
numbers([
    "On the free plan, Pages serves only from a **public** repo.",
    "Open the Pages URL in Chrome on the phone.",
    "Chrome menu -> Add to Home screen / Install app.",
    "Launch from the icon — full-screen and offline-capable.",
    "You may switch the repo **back to private** afterwards; the installed app keeps working "
    "because everything is already cached on the phone. You only need it public again to "
    "reinstall or push a code update.",
])
p("Safe to make public: only code is exposed — no spending data leaves the phone. (But note "
  "the CLI's confidential codes in section 16; change them before publishing.)")
h(2, "13.4 Local testing")
code(
"""cd evalue_mobile
python3 -m http.server 8099
# phone on same Wi-Fi: open http://<PC-LAN-IP>:8099
# (some browsers require https for install; use GitHub Pages for that)""")

# ===========================================================================
h(1, "14. Usage guides")
h(2, "14.1 CLI")
numbers([
    "Run `python3 Evalue_Beta_Phase.py` in the Evalue folder.",
    "Enter a date `DD/MM/YYYY` to work on that day (or `LogOut` to exit).",
    "On the 1st of a month you will be asked to set that month's budget.",
    "Use Add to log expenses by category (type `Done` to finish a category, `Exit` to leave).",
    "Use Display to view a day, a specific date, the overall summary, the full database, or "
    "saved amounts.",
    "At month-end (or by answering `yes` to the override prompt) the month's saved figure is "
    "committed.",
])
h(2, "14.2 Desktop dashboard")
numbers([
    "Run `python3 evalue_server.py` and open `http://localhost:8000`.",
    "Read the KPIs and charts; use the range selector to focus a period.",
    "Add an expense or set a budget with the on-page forms; deletes are one click in the "
    "recent table. Every change writes straight to `Evalue.json`.",
])
h(2, "14.3 Mobile app")
numbers([
    "Install via GitHub Pages (section 13) — then it runs offline from its icon.",
    "Dashboard tab: KPIs + charts. Add tab: log expenses / set budgets / delete. Data tab: "
    "export, import, reset, wipe.",
    "To start from your latest PC data, Export on PC and Import on the phone once.",
])

# ===========================================================================
h(1, "15. Edge cases & gotchas")
table(
    ["Situation", "What happens"],
    [
        ["Category typed in any case / with spaces (CLI)", "`.strip().capitalize()` normalises it (food -> Food)"],
        ["Same day, multiple expenses", "Each appends to the category list; deletable by index"],
        ["Invalid date in any interface", "Rejected (CLI: 'Invalid date format'; web: HTTP 400 toast)"],
        ["Amount <= 0 or non-numeric", "Rejected; you are asked again"],
        ["Extra budget is 0 (from 08/2025)", "Any Extra spend counts as fully over budget"],
        ["Partial latest month (11/2025)", "Totals are for days entered so far only"],
        ["saved_section vs a fresh calc", "May differ — saved figures are month-end snapshots"],
        ["Phone vs PC data", "Independent copies; bridge with Export/Import"],
        ["Editing the JSON by hand", "Fine if you keep the schema (section 3) intact"],
    ],
)

# ===========================================================================
pagebreak()
h(1, "16. Known limitations & the 'unoptimized backend'")
p("Stated plainly, as acknowledged from the outset, the original engine is functional but "
  "rough in places. The interfaces were built on top of it deliberately without rewriting it. "
  "The honest list:")
bullets([
    "**Many tiny disk writes** — the CLI saves the whole JSON after every single amount. Safe, "
    "but not efficient. The web server instead does one read-modify-write per change.",
    "**The 2500 'pool' is hard-coded** in `saved_money` (section 6.3). Changing your effective "
    "monthly pool means editing the source.",
    "**saved_section holds snapshots**, not live values, so it can drift from a fresh "
    "recomputation if expenses are added after a month was committed.",
    "**February's month-end is not triggered** by the date hook in `monthly_allowance` (only "
    "30/31-day ends are listed there), though `saved_money` itself handles 28/29 Feb when "
    "reached.",
    "**No multi-user / no auth** — it is a single-person tool. The CLI's two confidential code "
    "strings (a delete-all code and a wipe trigger) are embedded in the source; **treat them "
    "as secrets and change them before making the repo public.**",
    "**Phone and PC do not auto-sync** — by design, but it means a manual Export/Import step.",
    "**The desktop dashboard's Chart.js loads from a CDN** (the mobile app bundles it locally); "
    "the desktop page therefore needs internet on first load, unlike the phone app.",
])
p("None of these affect correctness of the numbers shown; they are efficiency and polish "
  "items, several of which are good candidates for the roadmap.")

# ===========================================================================
h(1, "17. Roadmap & future plans")
h(2, "17.1 Done")
bullets([
    "CLI engine: daily expenses across three categories, monthly budgets, month-end savings, "
    "summaries, full-database export, JSON persistence.",
    "Desktop dashboard: zero-dependency Python server over the same file, six charts + KPIs, "
    "add/delete/budget forms.",
    "Mobile app: fully offline installable PWA with the same analytics, localStorage data, "
    "Export/Import compatible with Evalue.json, seeded from the real 158-day dataset.",
    "Brand: bespoke Sigma-plus-currency-bars logo across headers and app icons.",
    "Verified: server endpoints, data integrity, offline operation, zero external calls, "
    "service-worker caching, persistence across reloads.",
])
h(2, "17.2 Next candidates")
bullets([
    "**One-tap phone<->PC sync** over Tailscale or same-Wi-Fi, newest-wins per day/month.",
    "**Configurable monthly pool** (replace the hard-coded 2500) and editable budgets in the "
    "UI for every month.",
    "**Recompute-vs-snapshot toggle** for savings, so you can see both the committed figure "
    "and a live calculation.",
    "**Investment / stock tracking** and monthly review suggestions (the README's long-term "
    "vision).",
    "**Bundle Chart.js locally for the desktop dashboard too**, so it matches the phone app's "
    "zero-external-calls property.",
    "**More analytics:** 7-day moving average, weekday patterns, category month-over-month "
    "deltas, budget burn-down within a month.",
])

# ===========================================================================
h(1, "18. Glossary")
table(
    ["Term", "Meaning"],
    [
        ["Allotment / Allowance", "The monthly budget set per category (monthly_allotment)."],
        ["saved_section", "The per-month committed saved/overspent figure (can be negative)."],
        ["tally_amount (2500)", "The hard-coded monthly reference pool used in the savings formula."],
        ["PWA", "Progressive Web App — a website installable like an app that works offline."],
        ["Service worker", "Background script that caches the app for offline use."],
        ["localStorage", "Per-site key-value storage in the browser; where the phone keeps data."],
        ["Secure context", "An origin (https or localhost) where install / service workers are allowed."],
        ["GitHub Pages", "Free static hosting that serves a repo as an HTTPS website."],
        ["Maskable icon", "An icon with safe-zone padding so Android can crop it to any shape."],
        ["KPI card", "A headline metric box (total spent, average/day, total saved, last month)."],
    ],
)

# ===========================================================================
pagebreak()
h(1, "Appendix A — full file tree & sizes")
code(
"""Evalue/
├── Evalue_Beta_Phase.py     ← the original CLI engine (420 lines)
├── Evalue.json              ← the single data file (~11.5 KB, 158 days)
├── README.md                ← project readme
├── .gitignore
├── evalue_server.py         ← desktop dashboard server (stdlib only)
├── dashboard.html           ← desktop dashboard page (Chart.js via CDN)
├── evalue_mobile/           ← offline installable PWA (~392 KB)
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── css/{fonts.css, style.css}
│   ├── fonts/inter.woff2                 (~48 KB)
│   ├── js/vendor/chart.umd.min.js        (~204 KB)
│   ├── js/{seed.js, store.js, app.js}
│   └── icons/{icon-192.png, icon-512.png, icon-maskable-512.png}
└── docs/
    ├── build_docs.py        ← this generator (no dependencies)
    └── Evalue_Documentation.odt   ← the document you are reading""")

h(1, "Appendix B — useful commands")
code(
"""# CLI
python3 Evalue_Beta_Phase.py

# Desktop dashboard
python3 evalue_server.py            # http://localhost:8000
python3 evalue_server.py 8077       # custom port

# Mobile app — local test
cd evalue_mobile && python3 -m http.server 8099

# Regenerate this documentation
python3 docs/build_docs.py

# Quick data sanity check
python3 -c "import json;d=json.load(open('Evalue.json'));print(len(d['data_by_date']),'days')" """)

h(1, "Appendix C — colour palette & design tokens")
table(
    ["Token", "Value", "Use"],
    [
        ["--bg", "#0b1020", "App background (dark navy)"],
        ["--panel", "#141a2e", "Card background"],
        ["--accent", "#6ea8ff", "Primary blue (links, buttons, logo gradient start)"],
        ["--extra / purple", "#b07cff", "Purple (Extra category, logo gradient end)"],
        ["Food", "#f6b73c", "Amber — Food category"],
        ["Travel", "#4aa8ff", "Blue — Travel category"],
        ["Extra", "#b07cff", "Purple — Extra category"],
        ["--good", "#34d399", "Green — positive savings"],
        ["--bad", "#fb7185", "Red — overspending / negative savings"],
    ],
)

h(1, "Appendix D — complete reference")
h(2, "D.1 CLI methods (Evalue_Beta_Phase.py)")
table(
    ["Method", "Role"],
    [
        ["__init__", "Load Evalue.json into the three dicts"],
        ["Listing(date)", "Ensure the day exists; set current day; run the monthly hook"],
        ["Expenses(date)", "Add / Delete / Display / Return menu loop"],
        ["add_expense()", "Add amounts to a category until Done/Exit (saves each)"],
        ["delete_expense()", "Delete by index from a category until 'all done'"],
        ["display_expense()", "Current day / specific day / summary / full DB / saved / exit"],
        ["display_category(cat)", "Print one category's list for the current day"],
        ["monthly_allowance()", "Day-1 set budget; last-day trigger savings"],
        ["monthly_tally(mk)", "Sum spend per category for a month"],
        ["saved_amount(mk)", "Print spent/allowance/residue; call saved_money"],
        ["saved_money(mk)", "Compute (2500 - spent) and commit/temp-store the saved figure"],
        ["export_data()", "Print the whole database to the terminal"],
        ["save_data()", "Write the three dicts back to Evalue.json"],
        ["delete_all_data()", "Wipe all data after a confidential code matches"],
    ],
)
h(2, "D.2 HTTP endpoints (evalue_server.py)")
table(
    ["Endpoint", "Action"],
    [
        ["GET /", "Dashboard HTML with injected data"],
        ["GET /api/data", "Full JSON state"],
        ["POST /api/expense", "Add one expense"],
        ["POST /api/expense/delete", "Delete one expense by index"],
        ["POST /api/allotment", "Set a month's budget"],
    ],
)
h(2, "D.3 Store functions (evalue_mobile/js/store.js)")
table(
    ["Function", "Action"],
    [
        ["init / getData", "Load or seed; return data"],
        ["addExpense / deleteExpense", "Add / remove one expense"],
        ["setAllotment / setSaved", "Set a month's budget / saved figure"],
        ["exportJSON / importJSON", "Serialise / load (replace or merge)"],
        ["resetToSeed / wipe", "Restore bundled snapshot / erase all"],
    ],
)

spacer()
p("End of document. Generated by docs/build_docs.py on 2026-06-13.", style="Standard")

# ===========================================================================
#  ODT ASSEMBLY
# ===========================================================================
body_xml = "\n".join(parts)

NS = (
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
    'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
    'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
    'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
    'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
    'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"'
)

content_xml = f'''<?xml version="1.0" encoding="UTF-8"?>
<office:document-content {NS} office:version="1.2">
<office:automatic-styles/>
<office:body><office:text>
{body_xml}
</office:text></office:body>
</office:document-content>'''

styles_xml = f'''<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles {NS} office:version="1.2">
<office:font-face-decls>
  <style:font-face style:name="Sans" svg:font-family="'Liberation Sans'" style:font-family-generic="swiss"/>
  <style:font-face style:name="Mono" svg:font-family="'DejaVu Sans Mono'" style:font-family-generic="modern" style:font-pitch="fixed"/>
</office:font-face-decls>
<office:styles>
  <style:default-style style:family="paragraph">
    <style:paragraph-properties fo:line-height="120%"/>
    <style:text-properties style:font-name="Sans" fo:font-size="11pt"/>
  </style:default-style>

  <style:style style:name="Standard" style:family="paragraph">
    <style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.18cm" fo:line-height="124%"/>
    <style:text-properties style:font-name="Sans" fo:font-size="11pt" fo:color="#222222"/>
  </style:style>

  <style:style style:name="DocTitle" style:family="paragraph">
    <style:paragraph-properties fo:text-align="center" fo:margin-bottom="0.1cm"/>
    <style:text-properties style:font-name="Sans" fo:font-size="24pt" fo:font-weight="bold" fo:color="#6a4bd6"/>
  </style:style>
  <style:style style:name="DocSubtitle" style:family="paragraph">
    <style:paragraph-properties fo:text-align="center" fo:margin-bottom="0.6cm"/>
    <style:text-properties style:font-name="Sans" fo:font-size="12pt" fo:font-style="italic" fo:color="#666666"/>
  </style:style>

  <style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:default-outline-level="1">
    <style:paragraph-properties fo:margin-top="0.55cm" fo:margin-bottom="0.2cm" fo:keep-with-next="always"/>
    <style:text-properties style:font-name="Sans" fo:font-size="18pt" fo:font-weight="bold" fo:color="#3f6fe0"/>
  </style:style>
  <style:style style:name="Heading_20_2" style:display-name="Heading 2" style:family="paragraph" style:default-outline-level="2">
    <style:paragraph-properties fo:margin-top="0.4cm" fo:margin-bottom="0.15cm" fo:keep-with-next="always"/>
    <style:text-properties style:font-name="Sans" fo:font-size="14pt" fo:font-weight="bold" fo:color="#6a3fd0"/>
  </style:style>
  <style:style style:name="Heading_20_3" style:display-name="Heading 3" style:family="paragraph" style:default-outline-level="3">
    <style:paragraph-properties fo:margin-top="0.3cm" fo:margin-bottom="0.1cm" fo:keep-with-next="always"/>
    <style:text-properties style:font-name="Sans" fo:font-size="12pt" fo:font-weight="bold" fo:color="#222222"/>
  </style:style>

  <style:style style:name="Code" style:family="paragraph">
    <style:paragraph-properties fo:background-color="#f2f4f7" fo:padding="0.12cm" fo:margin-top="0.1cm" fo:margin-bottom="0.1cm" fo:border="0.5pt solid #d7dde5"/>
    <style:text-properties style:font-name="Mono" fo:font-size="9.5pt" fo:color="#1a2733"/>
  </style:style>

  <style:style style:name="ListItem" style:family="paragraph" style:parent-style-name="Standard">
    <style:paragraph-properties fo:margin-bottom="0.08cm"/>
  </style:style>

  <style:style style:name="PageBreak" style:family="paragraph" style:parent-style-name="Standard">
    <style:paragraph-properties fo:break-before="page"/>
  </style:style>

  <style:style style:name="TblHead" style:family="paragraph">
    <style:paragraph-properties fo:margin="0cm"/>
    <style:text-properties style:font-name="Sans" fo:font-size="10pt" fo:font-weight="bold" fo:color="#ffffff"/>
  </style:style>
  <style:style style:name="TblCell" style:family="paragraph">
    <style:paragraph-properties fo:margin="0cm"/>
    <style:text-properties style:font-name="Sans" fo:font-size="10pt" fo:color="#222222"/>
  </style:style>

  <style:style style:name="Bold" style:family="text">
    <style:text-properties fo:font-weight="bold"/>
  </style:style>
  <style:style style:name="Mono" style:family="text">
    <style:text-properties style:font-name="Mono" fo:font-size="9.5pt" fo:background-color="#f2f4f7" fo:color="#5b3fb0"/>
  </style:style>

  <text:list-style style:name="Bullets">
    <text:list-level-style-bullet text:level="1" text:bullet-char="•">
      <style:list-level-properties text:space-before="0.5cm" text:min-label-width="0.4cm"/>
    </text:list-level-style-bullet>
  </text:list-style>
  <text:list-style style:name="Numbers">
    <text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix=".">
      <style:list-level-properties text:space-before="0.5cm" text:min-label-width="0.5cm"/>
    </text:list-level-style-number>
  </text:list-style>

  <style:style style:name="Tbl" style:family="table">
    <style:table-properties style:width="17cm" table:align="margins" fo:margin-top="0.15cm" fo:margin-bottom="0.25cm"/>
  </style:style>
  <style:style style:name="Tbl.col" style:family="table-column">
    <style:table-column-properties style:use-optimal-column-width="true"/>
  </style:style>
  <style:style style:name="Tbl.hcell" style:family="table-cell">
    <style:table-cell-properties fo:background-color="#4a63d8" fo:padding="0.12cm" fo:border="0.5pt solid #9bb6d4"/>
  </style:style>
  <style:style style:name="Tbl.cell" style:family="table-cell">
    <style:table-cell-properties fo:background-color="#ffffff" fo:padding="0.12cm" fo:border="0.5pt solid #cdd6e2"/>
  </style:style>
</office:styles>
<office:automatic-styles>
  <style:page-layout style:name="PL">
    <style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" style:print-orientation="portrait" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/>
  </style:page-layout>
</office:automatic-styles>
<office:master-styles>
  <style:master-page style:name="Standard" style:page-layout-name="PL"/>
</office:master-styles>
</office:document-styles>'''

meta_xml = '''<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2">
<office:meta>
  <dc:title>Evalue - Personal Finance Tracker - Complete Documentation</dc:title>
  <dc:creator>Evalue project</dc:creator>
  <dc:date>2026-06-13T00:00:00</dc:date>
  <meta:generator>build_docs.py</meta:generator>
</office:meta>
</office:document-meta>'''

manifest_xml = '''<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
</manifest:manifest>'''

# Validate the XML parts parse before zipping.
import xml.dom.minidom as _md
for name, blob in (("content.xml", content_xml), ("styles.xml", styles_xml),
                   ("meta.xml", meta_xml), ("manifest.xml", manifest_xml)):
    _md.parseString(blob)

out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Evalue_Documentation.odt")
with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
    # mimetype MUST be first and stored uncompressed.
    zi = zipfile.ZipInfo("mimetype")
    zi.compress_type = zipfile.ZIP_STORED
    z.writestr(zi, "application/vnd.oasis.opendocument.text")
    z.writestr("META-INF/manifest.xml", manifest_xml)
    z.writestr("content.xml", content_xml)
    z.writestr("styles.xml", styles_xml)
    z.writestr("meta.xml", meta_xml)

print("Wrote", out_path)
print("Body blocks:", len(parts))
