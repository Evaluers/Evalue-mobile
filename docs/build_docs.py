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
subtitle("Complete documentation · CLI engine · Desktop dashboard · Offline mobile app (freelancing, budgets & pools) · 2026-06-13")

p("This document is the single, complete reference for the Evalue project as it stands today. "
  "Evalue began as a command-line expense tracker and has grown into a personal-finance app "
  "built around Deepaansh's freelancing income: it records what you earn per project, splits "
  "each payment into tax / investment / personal pots, derives a monthly spending budget from "
  "the money you have actually **received**, auto-covers overspend from a buffer, and grows an "
  "emergency fund — all offline on the phone. This reference covers every component, the full "
  "data model, the money engine rule-by-rule, the UI, how it was tested, and how to run and "
  "deploy it. Note: the earlier sample data was placeholder and has been removed; the app now "
  "starts fresh from June 2026.")

# ---- Contents ----
h(1, "Contents")
numbers([
    "Overview (what Evalue is, in one minute)",
    "The three components (one project, three faces)",
    "The data model (Evalue's stored state)",
    "Fresh start — the placeholder data was removed",
    "The original CLI application (Evalue_Beta_Phase.py)",
    "The desktop web dashboard",
    "The mobile app — structure & navigation",
    "The freelancing / earnings module (projects, Templates 1 & 2)",
    "The money engine — every rule (the heart of Evalue)",
    "The dashboard — KPIs, earnings, budget & pools, charts",
    "Expenses — the day list, notes & a day's detail",
    "The Budget tab — auto budget + manual override",
    "Settings & the emergency fund",
    "Exporting project data to a spreadsheet",
    "Data, backup & sync (Import / Export)",
    "The logo",
    "Offline / PWA mechanics",
    "Testing — engine unit tests + in-browser checks",
    "Deployment (GitHub Pages, install)",
    "Usage guide",
    "Edge cases, gotchas & the timing model",
    "Known limitations & deferred items",
    "Roadmap & future plans",
    "Glossary",
    "Appendix A — file tree & sizes",
    "Appendix B — useful commands",
    "Appendix C — colour palette & design tokens",
    "Appendix D — complete reference (methods, functions, columns)",
])

# ===========================================================================
pagebreak()
h(1, "1. Overview (what Evalue is, in one minute)")
p("Evalue answers two questions for a freelancer: **how much have I actually made, and how "
  "much can I safely spend?** You log each piece of freelance work in a project folder; when "
  "its payment lands you mark it **Received**. Received money is split — **30% Tax, 50% "
  "Invest, 20% Personal** — and the Personal slice is split again into a **monthly spending "
  "budget, a buffer, and an emergency-fund top-up**. Day-to-day spending then draws against "
  "that budget, with the buffer quietly covering anything over a category's cap.")
p("Everything runs on the phone, fully offline, with the data stored on the device. There are "
  "three faces to the project (next section), but the **mobile app** is where all the "
  "freelancing and budgeting features live.")

# ===========================================================================
h(1, "2. The three components (one project, three faces)")
table(
    ["Component", "What it is", "Where it runs", "Data store"],
    [
        ["CLI engine", "Evalue_Beta_Phase.py — the original menu-driven tracker", "Terminal (PC)", "Evalue.json (file)"],
        ["Desktop dashboard", "evalue_server.py + dashboard.html — charts over the JSON", "Local browser via a Python server", "Evalue.json (same file)"],
        ["Mobile app", "evalue_mobile/ — installable offline PWA (the main app)", "Phone / laptop browser, home-screen app", "Phone localStorage (own copy)"],
    ],
)
p("The CLI and the desktop dashboard share the same file on disk. The mobile app keeps its "
  "own copy in the browser's storage (a phone cannot read a file on the PC); the two are "
  "bridged on demand with Import / Export. All the work described from section 7 onward is the "
  "**mobile app**.")

# ===========================================================================
h(1, "3. The data model (Evalue's stored state)")
p("Everything Evalue knows lives in one object, persisted to localStorage on the phone (key "
  "`evalue_data`) and to `Evalue.json` on the PC. Its shape:")
code(
"""{
  "data_by_date": {
    "DD/MM/YYYY": {
      "Food":   [ { "amount": <num>, "note": "<text>" }, ... ],
      "Travel": [ ... ],
      "Extra":  [ ... ]
    }, ...
  },
  "monthly_allotment": {            // MANUAL budget overrides only
    "MM/YYYY": { "Food": <int>, "Travel": <int>, "Extra": <int> }, ...
  },
  "saved_section": { "MM/YYYY": <num>, ... },   // legacy (CLI), now unused by the app
  "earnings": {
    "projects": [ {
        "id": <int>, "name": "<text>", "created": "DD/MM/YYYY",
        "log":        [ <Template-1 row>, ... ],   // work entries
        "allocation": [ <Template-2 row>, ... ]    // tax/personal/invest per date
    }, ... ],
    "nextId": <int>
  },
  "settings": { "emergencyCap": 50000, "emergencyStart": 0 }
}""")
table(
    ["Key", "Meaning"],
    [
        ["data_by_date", "Expenses per day per category. Each entry is now {amount, note} (the note records what it was for)."],
        ["monthly_allotment", "Only holds MANUAL budget overrides; the normal budget is computed from earnings."],
        ["saved_section", "Legacy CLI savings; the mobile app no longer uses it."],
        ["earnings.projects[]", "Freelance project folders, each with a work log (Template 1) and an allocation sheet (Template 2)."],
        ["settings", "Emergency-fund cap (the 'min-max' ceiling) and opening balance."],
    ],
)
p("Format change to note: an expense used to be a bare number; it is now `{amount, note}`. The "
  "app migrates old bare-number data automatically, but the original CLI "
  "(`Evalue_Beta_Phase.py`) would not read the new shape — the mobile app is the source of "
  "truth for this data going forward.")

h(2, "3.1 Template 1 — the work log (15 columns)")
table(
    ["Column", "Meaning / behaviour"],
    [
        ["Month", "MM/YYYY, auto-derived from Date (informational)"],
        ["Date", "Work / initiation date (DD/MM/YYYY)"],
        ["Project", "Project label (defaults to the folder name)"],
        ["Task ID / Task No.", "Free-text identifiers"],
        ["Rate/hr, Hours", "Informational only — NEVER used in any calculation (Hours is free text: '2 hr', '30 min', …)"],
        ["USD", "Amount in USD for the task"],
        ["Conv. Rate", "USD→INR conversion rate"],
        ["INR Received", "Auto = USD × Conv. Rate (editable)"],
        ["Partner Share", "Auto = 45% of INR (editable)"],
        ["My Share", "Auto = INR − Partner = 55% of INR (editable)"],
        ["Bonus", "Any bonus added to your share"],
        ["Received Date", "When the payment LANDED. Auto-set to today when Status → Received. Its month decides which budget pool the money funds."],
        ["Status", "Received / Pending / Under Processing"],
    ],
)
h(2, "3.2 Template 2 — the allocation sheet (6 columns)")
p("Auto-filled per date from the work log, and hand-editable (manual edits are preserved when "
  "the log changes):")
table(
    ["Column", "Formula"],
    [
        ["Date", "A date that has work-log entries"],
        ["My Share", "Sum of My Share for that date"],
        ["After Bonus", "My Share + Bonus"],
        ["Tax (30%)", "30% of After Bonus"],
        ["Personal (20%)", "20% of After Bonus"],
        ["Invest (50%)", "50% of After Bonus"],
    ],
)

# ===========================================================================
h(1, "4. Fresh start — the placeholder data was removed")
p("Earlier builds shipped with ~158 days of sample expenses and made-up savings. That was "
  "acknowledged dummy data and has been **deleted**. The app now seeds **empty** (`js/seed.js` "
  "holds no records) and begins from **June 2026** — every figure you see is real. To carry "
  "data in, use the Data tab's Import; to start over, use Wipe.")

# ===========================================================================
pagebreak()
h(1, "5. The original CLI application (Evalue_Beta_Phase.py)")
p("A single ~420-line Python file (one class, standard library only) that still runs in the "
  "terminal. It is the project's origin and is kept intact.")
bullets([
    "Greets by time of day, then loops on a date prompt (DD/MM/YYYY), 'LogOut', or a "
    "confidential delete code.",
    "**Listing** ensures the day exists and runs a month hook (set a budget on the 1st; trigger "
    "month-end savings on the last day).",
    "**Expenses** menu: Add / Delete / Display. Add accepts amounts per category until 'Done'; "
    "every amount is saved immediately.",
    "**Savings** (saved_money): a hard-coded monthly pool of 2500 minus the month's spend, "
    "committed at month end. This is the legacy model — the mobile app replaces it entirely "
    "with the earnings-driven engine in section 9.",
    "Two confidential code strings (delete-all, wipe) are embedded in the source — treat them "
    "as secrets and change them before publishing publicly.",
])

# ===========================================================================
h(1, "6. The desktop web dashboard")
p("A separate, local dashboard: a zero-dependency Python server (`evalue_server.py`, "
  "stdlib `http.server`) that serves `dashboard.html` and a small JSON API, reading and "
  "writing the same `Evalue.json` the CLI uses. It renders charts (Chart.js via CDN) and lets "
  "you add/delete expenses and set budgets. It is the read-mostly desktop view; the "
  "freelancing and money-engine features described below live in the mobile app and are not "
  "part of the desktop dashboard.")
code(
"""cd Evalue
python3 evalue_server.py        # http://localhost:8000  (8000 default; pass a port to change)""")

# ===========================================================================
pagebreak()
h(1, "7. The mobile app — structure & navigation")
p("The mobile app (`evalue_mobile/`) is a Progressive Web App: static HTML/CSS/JS, installable "
  "to the home screen, fully offline. A bottom bar has three destinations; the **Add** "
  "destination has its own three-way toggle, and two deeper detail views open from it.")
table(
    ["Destination", "Contents"],
    [
        ["Dashboard", "KPIs (incl. Net saved), the Freelance-earnings card, the Budget & pools card, and the charts."],
        ["Add → Earned", "The project folder list (default). Create / open projects; sort & filter."],
        ["Add → Expense", "A day list (today on top). Open a day to add/see that day's spends."],
        ["Add → Budget", "This month's auto-computed budget box + a manual override form."],
        ["Data", "Export (JSON & spreadsheet), Import, the Emergency-fund settings, Reset / Wipe."],
        ["Project detail", "Opens from Earned: Template 1 work log + Template 2 allocation grids."],
        ["Day detail", "Opens from Expense: add-expense form + that day's entries."],
    ],
)
p("Earned is the default Add tab because logging earnings is what drives the whole budget.")

# ===========================================================================
h(1, "8. The freelancing / earnings module (projects, Templates 1 & 2)")
h(2, "8.1 Projects")
p("Each freelance engagement is a **project folder**. The list shows, per project, the "
  "after-bonus total coloured by payment status, with a tag:")
table(
    ["Status (rolled up from its tasks)", "Colour", "Tag"],
    [
        ["Pending (any task still pending)", "Red", "- Pending"],
        ["Under Processing (none pending, some processing)", "Yellow", "- Processing"],
        ["Received (all tasks received)", "Green", "- Received"],
    ],
)
p("**Sort** the list by Date, Duration, Amount or Month (ascending/descending). **Filter** by "
  "status with a separate dropdown (All / Received / Pending / Under Processing). Sorting by "
  "**Month** adds a 'Received by month' summary showing how much landed in each month.")
h(2, "8.2 The calculation chain (Template 1)")
p("You enter **USD** and the **Conversion Rate**; everything else cascades (each still "
  "hand-editable):")
code(
"""USD × Conv. Rate         -> INR Received
INR Received × 45%       -> Partner Share
INR Received − Partner   -> My Share        (= 55% of INR)
My Share + Bonus         -> After Bonus""")
p("Rate/hr and Hours are notes only and never affect any number (you already know what each "
  "task pays from your freelance dashboard).")
h(2, "8.3 The allocation (Template 2)")
p("Per date, After Bonus is split **Tax 30% / Personal 20% / Invest 50%**. Cells auto-fill but "
  "can be overridden; overrides survive later edits to the work log. Note: the budget engine "
  "(next section) reads the **work log filtered to Received** rather than this sheet, so "
  "Template 2 is a per-date breakdown/reference — the pools always reflect real received money.")

# ===========================================================================
pagebreak()
h(1, "9. The money engine — every rule (the heart of Evalue)")
p("Implemented as a pure, unit-tested module (`js/finance.js`) with no DOM or storage, so the "
  "rules are testable and identical wherever they run. Given the data and the settings, it "
  "produces each month's pools and the running balances.")
h(2, "9.1 Splits")
bullets([
    "**After Bonus → Tax 30% · Invest 50% · Personal 20%.**",
    "**Personal → Budget 25% · Buffer 25% · Emergency/Invest 50%.**",
    "**Budget pool → Food 33% · Travel 22% · Extra 45%** (Extra is padded because exam / "
    "submission seasons hit it hardest).",
])
h(2, "9.2 Timing — a payment funds the month it is RECEIVED")
p("Only **Received** payments fund anything; Pending and Under-Processing money is ignored "
  "until it lands. A payment is allocated to the month of its **Received Date** — e.g. work on "
  "23 May approved on 2 June funds the **June** pool. There is no 'previous-month' shift "
  "(an earlier shift model was removed for being confusing). If a payment is not received "
  "before a month ends, it simply falls into the later month it is actually received.")
h(2, "9.3 Budget & buffer")
bullets([
    "**Budget pool (month M)** = 25% of the Personal received in M, split 33/22/45 across the "
    "three categories — these are the spending caps.",
    "**Buffer pool (month M)** = 25% of the Personal received in M. When spending exceeds a "
    "category's cap, the overage is drawn from the buffer automatically (it is not a category "
    "you spend from directly). If the buffer is exhausted too, the excess shows as uncovered.",
])
h(2, "9.4 Emergency fund (the waterfall)")
bullets([
    "Each month, the **50% of Personal** earmarked for Emergency/Invest first tops the "
    "**Emergency fund** toward its **cap** (a setting; default Rs.50,000).",
    "Whatever is over the cap **spills into Investment**.",
    "If the fund has been drawn down, the inflow **refills it to the cap first** before any "
    "spill.",
    "The balance **carries forward** month to month.",
    "An **opening balance** setting seeds money you already had before Evalue; the live balance "
    "is opening + everything accumulated (capped), shown on the dashboard and in Settings.",
])
h(2, "9.5 Month-end leftovers")
p("For **completed** months only, anything unspent (remaining budget + leftover buffer) is "
  "swept **to Emergency first** (toward the cap), and any remainder **to Investment**. The "
  "current month is left active.")
h(2, "9.6 Manual budget override")
p("If you set a budget for a month manually (monthly_allotment), it **replaces** that month's "
  "auto caps; buffer and emergency stay earnings-driven. Clearing it returns to auto.")
h(2, "9.7 Net position")
p("The dashboard's **Net saved** is the reverse of spending: **money available (budget + "
  "buffer) minus what you've spent** over the selected period. With nothing spent you keep it "
  "all; every rupee spent deducts from it. It can go negative if you overspend beyond the "
  "buffer.")

# ===========================================================================
pagebreak()
h(1, "10. The dashboard — KPIs, earnings, budget & pools, charts")
p("The dashboard recomputes every time it is opened, so it always reflects the latest data.")
h(2, "10.1 KPI cards")
table(
    ["Card", "Value"],
    [
        ["Total spent", "Spend over the selected range (+ day count)"],
        ["Avg / day", "Average daily spend (+ top category)"],
        ["Net saved", "Available (budget + buffer) − spent, for the range (reverse of spending)"],
        ["Invested", "The running Investment pot"],
    ],
)
h(2, "10.2 Freelance-earnings card")
p("Received (green), Pending (red), Processing (yellow), and Received-this-month — all keyed "
  "to the **received date**.")
h(2, "10.3 Budget & pools card")
p("Per-category caps with spend vs cap and 'buffer covers' when over; plus Buffer left, "
  "Emergency (balance / cap), Investment and Tax reserve.")
h(2, "10.4 Charts")
table(
    ["Chart", "Shows"],
    [
        ["Spending over time", "Daily category bars + a total trend line"],
        ["Cumulative spend", "Running total over the period"],
        ["Category split", "Doughnut of Food / Travel / Extra"],
        ["Net position by month", "Available (budget+buffer) − spent, per month (green/red)"],
        ["Budget vs actual", "Each month's effective budget vs actual spend"],
        ["Spend by month & category", "Stacked monthly totals"],
    ],
)

# ===========================================================================
h(1, "11. Expenses — the day list, notes & a day's detail")
p("The Expense tab is a **day list** — one card per day, **today always on top**, each showing "
  "that day's total and entry count. Tap a day to open its detail: an add-expense form "
  "(category, amount, and a **note** for what it was for) plus that day's entries with delete. "
  "Notes are stored alongside the amount and shown in the list.")

# ===========================================================================
h(1, "12. The Budget tab — auto budget + manual override")
p("A box shows **this month's budget**, auto-computed from the Personal received this month "
  "(total + per-category caps with spend/over indicators), updating itself as payments arrive. "
  "Below it, a form lets you **manually override** the caps for a month, with 'Back to auto' to "
  "remove the override.")

# ===========================================================================
h(1, "13. Settings & the emergency fund")
p("In the Data tab, the **Emergency fund** card shows the **live balance** (opening + "
  "auto-accumulated, against the cap) with a progress bar, and explains that it fills itself "
  "from 50% of each month's Personal. Two editable fields are the **limits**, not the balance:")
bullets([
    "**Cap** — the 'min-max' ceiling the fund fills toward (default Rs.50,000).",
    "**Opening balance** — what you had saved BEFORE Evalue (a one-time seed; default 0). The "
    "monthly inflow is computed live, not written back into this field — which is why it can "
    "stay at 0 while the live balance grows.",
])

# ===========================================================================
h(1, "14. Exporting project data to a spreadsheet")
p("The Data tab can download the project data as a spreadsheet. Spreadsheets cannot nest "
  "'sub-sheets' inside a sheet, so the structure is delivered as **two tabs per month**:")
bullets([
    "**'<Month> Log'** — Template 1: every task entry (all 15 columns), across all projects, "
    "for that month.",
    "**'<Month> Eval'** — Template 2: the allocations (Date / My Share / After Bonus / Tax / "
    "Personal / Invest) for that month.",
])
p("It is generated as a single SpreadsheetML 2003 `.xls` file (no library, fully offline) that "
  "opens with real tabs in Excel, Google Sheets and LibreOffice. The full JSON state is also "
  "downloadable separately.")

# ===========================================================================
pagebreak()
h(1, "15. Data, backup & sync (Import / Export)")
bullets([
    "**Export** the full state as `Evalue.json` (download or copy), or the projects as `.xls`.",
    "**Import** a JSON file or pasted text — Replace all, or Merge (incoming wins per "
    "day / month / project name).",
    "**Reset to seed** (empty) or **Wipe all** to clear the phone.",
    "Phone and PC keep independent copies (same JSON shape); move data either way with "
    "Export / Import when you want them to match.",
])

# ===========================================================================
h(1, "16. The logo")
p("The mark is a **summation sign (Sigma)** standing in for the 'E' of Evalue — fitting for a "
  "tracker that adds things up — with **two vertical bars dropping through it** like a dollar "
  "sign, signalling money without a national currency symbol. White on the blue→purple "
  "gradient. It exists as an inline SVG in the headers (crisp, no extra request) and as PNG "
  "app icons (192 / 512 / maskable-512).")

# ===========================================================================
h(1, "17. Offline / PWA mechanics")
bullets([
    "A **service worker** (`sw.js`, cache `evalue-v12`) pre-caches the whole app on first load "
    "and serves it cache-first, so it runs with no internet thereafter.",
    "Everything is **bundled locally** — Chart.js (`js/vendor/`), the Inter font (`fonts/`), "
    "all CSS/JS — so the app makes **zero external network calls**.",
    "Data lives in **localStorage**; the seed is empty.",
    "Bump `CACHE_VERSION` whenever a cached file changes; installed clients pick up the new "
    "version (a reload or two for the service worker to swap in).",
])

# ===========================================================================
pagebreak()
h(1, "18. Testing — engine unit tests + in-browser checks")
p("The money engine was unit-tested as a pure function, and every UI flow was driven in a real "
  "browser. All checks passed.")
h(2, "18.1 Engine unit tests (finance.js)")
table(
    ["Scenario", "Result"],
    [
        ["Splits: budget 25% / split 33-22-45, buffer 25%, emergency 50%", "Pass"],
        ["Received-only: Pending / Processing fund nothing", "Pass"],
        ["Received-date timing: work May, received June -> June pool", "Pass"],
        ["Received later (July) -> lands in July, not June", "Pass"],
        ["Cap fill + overflow spills to Investment", "Pass"],
        ["Drawn-down fund refills to cap before spilling", "Pass"],
        ["Buffer auto-covers per-category overspend", "Pass"],
        ["Completed-month leftovers -> Emergency then Investment", "Pass"],
        ["Manual override replaces caps; buffer/emergency stay auto", "Pass"],
    ],
)
h(2, "18.2 In-browser checks")
table(
    ["Check", "Result"],
    [
        ["USD x Conv -> INR -> Partner 45% / My Share 55%", "Pass (100x83 -> 8300 / 3735 / 4565)"],
        ["Mark Received -> Received Date auto = today -> caps fill", "Pass"],
        ["Status colours + tags on project cards", "Pass"],
        ["Sort (Date/Duration/Amount/Month) + Status filter", "Pass"],
        ["Received-by-month summary on Month sort", "Pass"],
        ["Day list (today on top) + day detail add/delete + notes", "Pass"],
        ["Budget tab auto box + manual override", "Pass"],
        ["Net saved = available - spent (605 -> 405 after spending 200)", "Pass"],
        ["Emergency live balance shown in Settings", "Pass"],
        ["Project export -> valid 2-tabs-per-month .xls", "Pass"],
        ["Dashboard / Data recompute every time they open", "Pass (fixed a stale-render bug)"],
        ["Loads & runs offline with the server stopped", "Pass"],
        ["Zero external network calls", "Pass"],
    ],
)

# ===========================================================================
h(1, "19. Deployment (GitHub Pages, install)")
p("The mobile app must be served from a secure context (https or localhost) for the service "
  "worker and install to work. Recommended: GitHub Pages.")
numbers([
    "Push the repo and enable Pages (Settings -> Pages -> deploy from a branch -> root).",
    "Open `https://<user>.github.io/<repo>/evalue_mobile/` on the phone (keep the trailing "
    "slash so the relative asset/manifest/service-worker paths resolve).",
    "Browser menu -> Add to Home screen / Install app.",
    "Launch from the icon — it now runs fully offline.",
])
p("On the free plan Pages needs a public repo to publish, but you can switch it back to "
  "private after installing (the app is already cached on the phone). Local test: "
  "`cd evalue_mobile && python3 -m http.server 8099`.")

# ===========================================================================
h(1, "20. Usage guide")
numbers([
    "Add -> Earned -> create a project; add a work row; type USD + Conv. Rate (INR / Partner / "
    "My Share fill in).",
    "When the payment lands, set Status -> Received (Received Date auto-fills to today) — its "
    "month's budget caps fill automatically.",
    "Add -> Expense -> open today -> log spends with a note; overspend is covered from the "
    "buffer.",
    "Dashboard -> watch Net saved, the pools, Emergency and Investment update.",
    "Add -> Budget -> see the auto budget, or set a manual override.",
    "Data -> export JSON or the projects spreadsheet; set the Emergency cap; import a backup.",
])

# ===========================================================================
pagebreak()
h(1, "21. Edge cases, gotchas & the timing model")
table(
    ["Situation", "What happens"],
    [
        ["A task is Pending / Under Processing", "It funds nothing until you mark it Received"],
        ["Mark a task Received", "Received Date auto-sets to today; that month's pools fill"],
        ["Received Date in a later month", "It funds that later month, not the work month"],
        ["Spend over a category cap", "The overage is auto-drawn from the buffer"],
        ["Buffer exhausted too", "The excess shows as uncovered (over budget)"],
        ["Emergency at cap", "New 50% inflow spills to Investment instead"],
        ["Emergency drawn down (future)", "Inflow refills to the cap first"],
        ["Manual budget set for a month", "Overrides the auto caps for that month only"],
        ["Net saved goes negative", "You spent beyond budget + buffer for the period"],
        ["Hours typed as '2 hr 30 min'", "Accepted as free text; never used in a calc"],
        ["Editing JSON by hand", "Fine if you keep the schema (section 3)"],
    ],
)

# ===========================================================================
h(1, "22. Known limitations & deferred items")
bullets([
    "**Emergency withdrawals** are not implemented yet (deferred — 'discuss later'). The fund "
    "only fills; the engine already supports refill-to-cap once withdrawals are added.",
    "**Phone and PC don't auto-sync** — by design; bridge with Import / Export.",
    "**The desktop dashboard** does not have the earnings / money-engine features; those are "
    "mobile-only.",
    "**Template 2 overrides** don't change the budget (the engine uses the received work log "
    "directly) — it's a per-date breakdown reference.",
    "**The CLI's confidential codes** are in its source — change them before publishing.",
    "**The desktop dashboard's Chart.js loads from a CDN** (the mobile app bundles it); the "
    "desktop page needs internet on first load, the phone app never does.",
])

# ===========================================================================
h(1, "23. Roadmap & future plans")
h(2, "23.1 Done")
bullets([
    "Freelance projects with Templates 1 & 2, the USD->INR->45/55 calc chain, and status "
    "tracking.",
    "The earnings-driven money engine: received-date timing, budget 33/22/45, auto-covering "
    "buffer, emergency waterfall with cap & carry-forward, leftover sweep, manual override, "
    "net position — pure and unit-tested.",
    "Day-based expenses with notes; the Budget tab; live emergency balance in Settings.",
    "Sort (Date/Duration/Amount/Month) + status filter + received-by-month summary.",
    "Project export to a multi-tab spreadsheet; full JSON Import/Export.",
    "Bespoke Sigma-plus-currency-bars logo; fully offline PWA.",
])
h(2, "23.2 Next candidates")
bullets([
    "**Emergency withdrawals** (record using the fund; the refill logic is ready).",
    "**Phone<->PC sync** over a private tunnel or same Wi-Fi.",
    "**Configurable split percentages** (45/55, 30/50/20, 25/25/50, 33/22/45) as settings.",
    "**Investment / tax dashboards** and longer-horizon analytics.",
    "**Received-date vs work-date toggle** if the funding month should ever follow the work "
    "date instead.",
])

# ===========================================================================
h(1, "24. Glossary")
table(
    ["Term", "Meaning"],
    [
        ["After Bonus", "My Share + Bonus — the amount that gets split 30/50/20"],
        ["Personal (20%)", "The slice that funds spending: split 25 budget / 25 buffer / 50 emergency-invest"],
        ["Budget pool", "25% of received Personal, split Food 33 / Travel 22 / Extra 45 — the caps"],
        ["Buffer", "25% of received Personal; auto-covers per-category overspend"],
        ["Emergency fund", "Fills from 50% of Personal toward a cap; overflow -> Investment; carries forward"],
        ["Received Date", "When a payment landed; its month decides which pool it funds"],
        ["Net saved", "Available (budget + buffer) minus spent — the reverse of spending"],
        ["Allocation", "Template 2 — the per-date Tax/Personal/Invest breakdown"],
        ["PWA / service worker", "Installable offline web app / the script that caches it"],
    ],
)

# ===========================================================================
pagebreak()
h(1, "Appendix A — file tree & sizes")
code(
"""Evalue/
├── Evalue_Beta_Phase.py      ← original CLI engine
├── Evalue.json               ← CLI / desktop data file
├── README.md  ·  .gitignore
├── evalue_server.py          ← desktop dashboard server (stdlib only)
├── dashboard.html            ← desktop dashboard page
├── evalue_mobile/            ← the offline app (PWA)
│   ├── index.html
│   ├── manifest.webmanifest  ·  sw.js  (cache evalue-v12)
│   ├── css/{fonts.css, style.css}
│   ├── fonts/inter.woff2                 (~48 KB, bundled)
│   ├── js/
│   │   ├── vendor/chart.umd.min.js       (~204 KB, bundled, no CDN)
│   │   ├── seed.js           ← empty (fresh start)
│   │   ├── finance.js        ← the money engine (pure, unit-tested)
│   │   ├── xlsx.js           ← SpreadsheetML export (no deps)
│   │   ├── store.js          ← localStorage data layer
│   │   └── app.js            ← UI controller + charts
│   └── icons/{icon-192, icon-512, icon-maskable-512}.png
└── docs/
    ├── build_docs.py         ← this generator (no dependencies)
    └── Evalue_Documentation.odt""")

h(1, "Appendix B — useful commands")
code(
"""# CLI
python3 Evalue_Beta_Phase.py

# Desktop dashboard
python3 evalue_server.py            # http://localhost:8000

# Mobile app — local test
cd evalue_mobile && python3 -m http.server 8099

# Regenerate this documentation
python3 docs/build_docs.py""")

h(1, "Appendix C — colour palette & design tokens")
table(
    ["Token", "Value", "Use"],
    [
        ["--bg / --panel", "#0b1020 / #141a2e", "App background / card background"],
        ["--accent", "#6ea8ff", "Primary blue (buttons, links, logo gradient start)"],
        ["purple", "#b07cff", "Extra category, logo gradient end"],
        ["Food / Travel / Extra", "#f6b73c / #4aa8ff / #b07cff", "Category colours"],
        ["--good / --bad", "#34d399 / #fb7185", "Received & positive / Pending & overspend"],
        ["--food (warn)", "#f6b73c", "Under Processing"],
    ],
)

h(1, "Appendix D — complete reference")
h(2, "D.1 Finance engine (js/finance.js)")
table(
    ["Item", "Detail"],
    [
        ["compute(data, settings, currentMonth)", "Returns perMonth pools, current month, emergency, investTotal, taxTotal, receivedByMonth"],
        ["Splits", "After-bonus 30/50/20; Personal 25/25/50; Budget 33/22/45"],
        ["Funding", "Received payments only, by Received-Date month (no shift)"],
        ["Waterfall", "Emergency to cap -> overflow to Investment; refill on drawdown; carry forward"],
        ["Leftovers", "Completed months: unspent budget + buffer -> Emergency then Investment"],
    ],
)
h(2, "D.2 Store functions (js/store.js)")
table(
    ["Function", "Action"],
    [
        ["addExpense / deleteExpense", "Add {amount, note} / remove an expense"],
        ["createProject / deleteProject / renameProject", "Project folders"],
        ["addLogRow / updateLogCell / deleteLogRow", "Template 1 (auto 45/55, USD x conv, received-date auto)"],
        ["updateAllocationCell / resetAllocationRow / recomputeAllocation", "Template 2 overrides"],
        ["setAllotment / setSetting", "Manual budget override / emergency cap & opening balance"],
        ["exportJSON / importJSON / resetToSeed / wipe", "Backup / restore / clear"],
    ],
)
h(2, "D.3 Work-log columns (Template 1)")
code(
"""Month · Date · Project · Task ID · Task No. · Rate/hr · Hours · USD · Conv. Rate
· INR Received · Partner Share · My Share · Bonus · Received Date · Status""")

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
