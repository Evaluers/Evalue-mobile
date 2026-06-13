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
subtitle("Complete documentation · CLI · Desktop dashboard · Offline, encrypted mobile app (freelancing, budgets & pools) · 2026-06-13")

p("This document is the single, complete reference for the Evalue project as it stands today. "
  "Evalue began as a command-line expense tracker and has grown into a personal-finance app "
  "built around Deepaansh's freelancing income: it records what you earn per project, splits "
  "each payment into tax / investment / personal pots, derives a monthly spending budget from "
  "the money you have actually **received**, auto-covers overspend from a buffer, and grows an "
  "emergency fund — all offline on the phone, now behind a **master-password lock with the "
  "data encrypted at rest**. This reference covers every component, the full data model, the "
  "security layer, the money engine rule-by-rule, the UI, how it was tested, and how to run and "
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
    "Security — the password lock & encryption at rest",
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
p("Everything runs on the phone, fully offline. The whole dataset is **encrypted at rest** and "
  "the app opens behind a **master password**. There are three faces to the project (next "
  "section), but the **mobile app** is where all the freelancing, budgeting and security "
  "features live.")

# ===========================================================================
h(1, "2. The three components (one project, three faces)")
table(
    ["Component", "What it is", "Where it runs", "Data store"],
    [
        ["CLI engine", "Evalue_Beta_Phase.py — the original menu-driven tracker", "Terminal (PC)", "Evalue.json (file)"],
        ["Desktop dashboard", "evalue_server.py + dashboard.html — charts over the JSON", "Local browser via a Python server", "Evalue.json (same file)"],
        ["Mobile app", "evalue_mobile/ — installable, encrypted, offline PWA (the main app)", "Phone / laptop browser, home-screen app", "Phone localStorage (encrypted)"],
    ],
)
p("The CLI and the desktop dashboard share the same file on disk. The mobile app keeps its own "
  "encrypted copy in the browser's storage (a phone cannot read a file on the PC); the two are "
  "bridged on demand with Import / Export. All the work described from section 7 onward is the "
  "**mobile app**.")

# ===========================================================================
h(1, "3. The data model (Evalue's stored state)")
p("Everything Evalue knows lives in one object. On the phone it is stored **encrypted** under "
  "`localStorage[\"evalue_data\"]` (an AES-GCM blob `iv:ciphertext`), with a small unencrypted "
  "meta record `localStorage[\"evalue_meta\"]` holding the salts + a one-way password verifier. "
  "On the PC the same object is the plain `Evalue.json`. Its shape (decrypted):")
code(
"""{
  "data_by_date": {
    "DD/MM/YYYY": {
      "Food":   [ { "amount": <num>, "note": "<text>" }, ... ],
      "Travel": [ ... ], "Extra": [ ... ]
    }, ...
  },
  "monthly_allotment": { "MM/YYYY": { "Food": <int>, "Travel": <int>, "Extra": <int> } },
  "saved_section": { "MM/YYYY": <num> },        // legacy (CLI), now unused by the app
  "earnings": {
    "projects": [ {
        "id": <int>, "name": "<text>", "created": "DD/MM/YYYY",
        "log":        [ <Template-1 row>, ... ],
        "allocation": [ <Template-2 row>, ... ]
    }, ... ],
    "nextId": <int>
  },
  "settings": { "emergencyCap": 50000, "emergencyStart": 0 }
}""")
table(
    ["Key (localStorage)", "Meaning"],
    [
        ["evalue_data", "The whole object above, AES-GCM encrypted (iv:ciphertext) on the phone."],
        ["evalue_meta", "Unencrypted: master_salt, master_verifier (one-way), enc_salt, iterations."],
        ["data_by_date", "Expenses per day per category; each entry is {amount, note}."],
        ["monthly_allotment", "Only holds MANUAL budget overrides; the normal budget is computed from earnings."],
        ["saved_section", "Legacy CLI savings; the mobile app no longer uses it."],
        ["earnings.projects[]", "Project folders, each with a work log (Template 1) + allocation (Template 2)."],
        ["settings", "Emergency-fund cap (the 'min-max') and opening balance."],
    ],
)

h(2, "3.1 Template 1 — the work log (15 columns)")
table(
    ["Column", "Meaning / behaviour"],
    [
        ["Month", "MM/YYYY, auto from Date (informational)"],
        ["Date", "Work / initiation date (DD/MM/YYYY)"],
        ["Project / Task ID / Task No.", "Labels (Project defaults to the folder name)"],
        ["Rate/hr, Hours", "Informational only — NEVER used in any calc (Hours is free text: '2 hr', '30 min')"],
        ["USD", "Amount in USD"],
        ["Conv. Rate", "USD→INR conversion rate"],
        ["INR Received", "Auto = USD × Conv. Rate (editable)"],
        ["Partner Share", "Auto = 45% of INR (editable)"],
        ["My Share", "Auto = INR − Partner = 55% of INR (editable)"],
        ["Bonus", "Added to your share"],
        ["Received Date", "When the payment LANDED. Auto-set to today when Status → Received. Its month decides which pool the money funds."],
        ["Status", "Received / Pending / Under Processing"],
    ],
)
h(2, "3.2 Template 2 — the allocation sheet (6 columns)")
table(
    ["Column", "Formula"],
    [
        ["Date", "A date that has work-log entries"],
        ["My Share / After Bonus", "Sum of My Share; After Bonus = My Share + Bonus"],
        ["Tax (30%) / Personal (20%) / Invest (50%)", "Shares of After Bonus (auto, override-able)"],
    ],
)

# ===========================================================================
h(1, "4. Fresh start — the placeholder data was removed")
p("Earlier builds shipped with ~158 days of sample expenses and made-up savings. That dummy "
  "data has been **deleted**. The app now seeds **empty** (`js/seed.js` holds no records) and "
  "begins from **June 2026** — every figure you see is real. Carry data in via the Data tab's "
  "Import; start over with Wipe.")

# ===========================================================================
pagebreak()
h(1, "5. The original CLI application (Evalue_Beta_Phase.py)")
p("A single ~420-line Python file (one class, standard library only) that still runs in the "
  "terminal. It is the project's origin and is kept intact.")
bullets([
    "Greets by time of day, then loops on a date prompt (DD/MM/YYYY), 'LogOut', or a "
    "confidential delete code.",
    "Listing ensures the day exists and runs a month hook (set a budget on the 1st; month-end "
    "savings on the last day).",
    "Expenses menu: Add / Delete / Display.",
    "Legacy savings model: a hard-coded monthly pool of 2500 minus the month's spend — the "
    "mobile app replaces this entirely with the earnings-driven engine (section 10).",
    "Two confidential code strings are embedded in the source — treat as secrets, change before "
    "publishing.",
])

# ===========================================================================
h(1, "6. The desktop web dashboard")
p("A separate, local dashboard: a zero-dependency Python server (`evalue_server.py`) serving "
  "`dashboard.html` and a small JSON API over the same `Evalue.json`. It renders charts and "
  "does basic add/delete. It is the read-mostly desktop view; the freelancing, money-engine "
  "and security features live in the mobile app and are not part of the desktop dashboard.")
code("""cd Evalue
python3 evalue_server.py        # http://localhost:8000""")

# ===========================================================================
pagebreak()
h(1, "7. The mobile app — structure & navigation")
p("The mobile app (`evalue_mobile/`) is a Progressive Web App: static HTML/CSS/JS, installable "
  "to the home screen, fully offline. It opens behind a lock screen (section 8); once unlocked, "
  "a bottom bar has three destinations, the Add destination has a three-way toggle, and two "
  "deeper detail views open from it.")
table(
    ["Destination", "Contents"],
    [
        ["Dashboard", "KPIs (incl. Net saved), the Freelance-earnings card, the Budget & pools card, the charts."],
        ["Add → Earned", "The project folder list (default). Create / open projects; sort & filter."],
        ["Add → Expense", "A day list (today on top). Open a day to add/see that day's spends."],
        ["Add → Budget", "This month's auto-computed budget box + a manual override form."],
        ["Data", "Export (JSON & spreadsheet), Import, Emergency settings, Lock now, Reset / Wipe."],
        ["Project detail", "Template 1 work log + Template 2 allocation grids."],
        ["Day detail", "Add-expense form + that day's entries."],
    ],
)

# ===========================================================================
pagebreak()
h(1, "8. Security — the password lock & encryption at rest")
p("The mobile app is gated by a **master password** and stores **all data encrypted** on the "
  "phone (modelled on Deepaansh's Vault password-manager app). Implemented in `js/crypto.js` "
  "with the browser's Web Crypto — which the installed PWA (https) and local testing "
  "(localhost) both provide.")
h(2, "8.1 How it works")
bullets([
    "**Key derivation:** PBKDF2-HMAC-SHA256, 200,000 iterations.",
    "**Encryption at rest:** the whole dataset is encrypted with **AES-GCM**; `evalue_data` "
    "holds `iv:ciphertext`, never plain JSON.",
    "**The password is never stored** — only a one-way **verifier** (a PBKDF2 hash with its own "
    "salt) is kept, to check the password on unlock.",
    "**Separate keys:** the AES key is derived with a DIFFERENT salt from the verifier, so the "
    "stored verifier can never be used to decrypt the data.",
    "**Key in memory only:** the decryption key lives in memory and is forgotten on lock or "
    "close — so the app **re-locks every time you open it** and asks for the password.",
])
h(2, "8.2 Screens & controls")
bullets([
    "**Setup** (first run) — create the password (min 6 chars), which derives the key and "
    "encrypts the initial data.",
    "**Unlock** (every open) — enter the password; a wrong password is rejected, the right one "
    "decrypts the data into memory.",
    "**Lock now** — a button in the Data tab locks immediately.",
    "**Forgot password? Reset** — wipes the encrypted data + password so a NEW password can be "
    "set. It is an escape hatch, not recovery: the old data is unrecoverable.",
])
h(2, "8.3 The backup reminder")
p("Because real encryption has no backdoor, **forgetting the password means the on-device data "
  "cannot be recovered**. Right after the password is created, a one-time modal reminds you to "
  "**export a backup** (the export is plain text, so it survives a forgotten password). The "
  "recovery path is therefore: Reset → set a new password → Import your last backup. Keep that "
  "export somewhere you trust, since it is unencrypted.")
h(2, "8.4 Privacy")
p("The app makes **zero external network calls**, so nothing about your finances ever leaves "
  "the phone, and the data at rest is encrypted. Trade-off: there is no automatic cloud backup "
  "— you own the backup via Export.")

# ===========================================================================
pagebreak()
h(1, "9. The freelancing / earnings module (projects, Templates 1 & 2)")
h(2, "9.1 Projects")
p("Each engagement is a **project folder**. The list shows each project's after-bonus total "
  "coloured by payment status, with a tag:")
table(
    ["Status (rolled up from its tasks)", "Colour", "Tag"],
    [
        ["Pending (any task still pending)", "Red", "- Pending"],
        ["Under Processing (none pending, some processing)", "Yellow", "- Processing"],
        ["Received (all tasks received)", "Green", "- Received"],
    ],
)
p("**Sort** by Date, Duration, Amount or Month (asc/desc). **Filter** by status with a separate "
  "dropdown. Sorting by **Month** adds a 'Received by month' summary of what landed each month.")
h(2, "9.2 The calculation chain (Template 1)")
p("Enter **USD** and the **Conversion Rate**; everything else cascades (each still editable):")
code(
"""USD × Conv. Rate         -> INR Received
INR Received × 45%       -> Partner Share
INR Received − Partner   -> My Share        (= 55% of INR)
My Share + Bonus         -> After Bonus""")
h(2, "9.3 The allocation (Template 2)")
p("Per date, After Bonus splits **Tax 30% / Personal 20% / Invest 50%** (auto, override-able; "
  "overrides survive log edits). The budget engine reads the **Received work log** directly, so "
  "Template 2 is a per-date breakdown reference — the pools always reflect real received money.")

# ===========================================================================
pagebreak()
h(1, "10. The money engine — every rule (the heart of Evalue)")
p("A pure, unit-tested module (`js/finance.js`) with no DOM or storage. Given the data and "
  "settings, it produces each month's pools and the running balances.")
h(2, "10.1 Splits")
bullets([
    "**After Bonus → Tax 30% · Invest 50% · Personal 20%.**",
    "**Personal → Budget 25% · Buffer 25% · Emergency/Invest 50%.**",
    "**Budget pool → Food 33% · Travel 22% · Extra 45%** (Extra padded for exam / submission "
    "seasons).",
])
h(2, "10.2 Timing — a payment funds the month it is RECEIVED")
p("Only **Received** payments fund anything. A payment is allocated to the month of its "
  "**Received Date** — work on 23 May approved on 2 June funds the **June** pool. There is no "
  "previous-month shift. If a payment is not received before a month ends, it falls into the "
  "later month it is actually received.")
h(2, "10.3 Budget & buffer")
bullets([
    "**Budget pool (month M)** = 25% of the Personal received in M, split 33/22/45 — the caps.",
    "**Buffer pool (month M)** = 25% of the Personal received in M; it AUTO-COVERS overspend "
    "beyond a category's cap (not a category you spend from). If exhausted, the excess shows as "
    "uncovered.",
])
h(2, "10.4 Emergency fund (the waterfall)")
bullets([
    "Each month the **50% of Personal** first tops the **Emergency fund** toward its **cap** "
    "(setting; default Rs.50,000).",
    "Whatever is over the cap **spills into Investment**.",
    "A drawn-down fund **refills to the cap first** before any spill.",
    "The balance **carries forward** month to month; an **opening balance** setting seeds "
    "pre-Evalue savings.",
])
h(2, "10.5 Month-end leftovers & manual override")
bullets([
    "For **completed** months, unspent budget + leftover buffer sweep **to Emergency first** "
    "(toward the cap), then **to Investment**.",
    "A **manual budget** for a month replaces that month's auto caps; buffer and emergency stay "
    "earnings-driven.",
])
h(2, "10.6 Net position")
p("The dashboard's **Net saved** is the reverse of spending: **money available (budget + "
  "buffer) minus what's spent** over the selected period. Spend nothing and you keep it all; "
  "every rupee spent deducts. It can go negative if you overspend beyond the buffer.")

# ===========================================================================
pagebreak()
h(1, "11. The dashboard — KPIs, earnings, budget & pools, charts")
p("The dashboard recomputes every time it is opened.")
table(
    ["Element", "Shows"],
    [
        ["KPI: Total spent / Avg per day", "Spend over the range; average + top category"],
        ["KPI: Net saved", "Available (budget + buffer) − spent (reverse of spending)"],
        ["KPI: Invested", "The running Investment pot"],
        ["Earnings card", "Received / Pending / Processing / Received-this-month (by received date)"],
        ["Budget & pools card", "Per-category caps vs spend (buffer covers); Buffer, Emergency, Investment, Tax"],
        ["Charts", "Spending over time, Cumulative, Category split, Net position by month, Budget vs actual, Spend by month & category"],
    ],
)

# ===========================================================================
h(1, "12. Expenses — the day list, notes & a day's detail")
p("The Expense tab is a **day list** — one card per day, **today always on top**, each showing "
  "that day's total and entry count. Tap a day for its detail: an add-expense form (category, "
  "amount and a **note** for what it was for) plus that day's entries with delete.")

# ===========================================================================
h(1, "13. The Budget tab — auto budget + manual override")
p("A box shows **this month's budget**, auto-computed from the Personal received this month "
  "(total + per-category caps with spend/over indicators), updating itself as payments arrive. "
  "Below it, a form **manually overrides** the caps for a month, with 'Back to auto'.")

# ===========================================================================
h(1, "14. Settings & the emergency fund")
p("In the Data tab, the **Emergency fund** card shows the **live balance** (opening + "
  "auto-accumulated, against the cap) with a progress bar, and explains it fills itself from "
  "50% of each month's Personal. Two editable fields are the **limits**, not the balance:")
bullets([
    "**Cap** — the 'min-max' ceiling (default Rs.50,000).",
    "**Opening balance** — what you had saved BEFORE Evalue (a one-time seed; default 0). The "
    "monthly inflow is computed live, not written back into this field.",
])

# ===========================================================================
h(1, "15. Exporting project data to a spreadsheet")
p("The Data tab downloads the project data as a spreadsheet. Spreadsheets cannot nest "
  "'sub-sheets', so the structure is **two tabs per month**: **'<Month> Log'** (Template 1, "
  "every task entry) and **'<Month> Eval'** (Template 2, the allocations). It is generated as a "
  "single SpreadsheetML 2003 `.xls` (no library, fully offline) that opens with real tabs in "
  "Excel, Google Sheets and LibreOffice.")

# ===========================================================================
h(1, "16. Data, backup & sync (Import / Export)")
bullets([
    "**Export** the full state as `Evalue.json` (download or copy), or the projects as `.xls`. "
    "A one-time reminder to export appears right after you set your password.",
    "**Import** a JSON file or pasted text — Replace all, or Merge (incoming wins per "
    "day / month / project name).",
    "**Reset to seed** (empty) or **Wipe all** to clear the data (keeps the password).",
    "Phone and PC keep independent copies (same JSON shape); move data either way with "
    "Export / Import.",
])

# ===========================================================================
h(1, "17. The logo")
p("A **summation sign (Sigma)** standing in for the 'E' of Evalue, with **two vertical bars "
  "dropping through it** like a dollar sign — money without a national currency symbol. White "
  "on the blue→purple gradient. It is an inline SVG in the headers and PNG app icons "
  "(192 / 512 / maskable-512).")

# ===========================================================================
pagebreak()
h(1, "18. Offline / PWA mechanics")
bullets([
    "A **service worker** (`sw.js`, cache `evalue-v15`) pre-caches the whole app shell on first "
    "load and serves it cache-first — fully offline thereafter.",
    "Everything is **bundled locally** — Chart.js (`js/vendor/`), the Inter font (`fonts/`), all "
    "CSS/JS — so the app makes **zero external network calls**.",
    "Data lives in **localStorage, encrypted** (the seed is empty).",
    "Bump `CACHE_VERSION` whenever a cached file changes; installed clients pick up the new "
    "version (a reload or two for the service worker to swap in).",
])

# ===========================================================================
h(1, "19. Testing — engine unit tests + in-browser checks")
p("The money engine was unit-tested as a pure function, and every UI flow — including the lock "
  "layer — was driven in a real browser. All checks passed.")
h(2, "19.1 Engine unit tests (finance.js)")
table(
    ["Scenario", "Result"],
    [
        ["Splits: budget 25% / 33-22-45, buffer 25%, emergency 50%", "Pass"],
        ["Received-only: Pending / Processing fund nothing", "Pass"],
        ["Received-date timing (work May, received June -> June pool; later -> later month)", "Pass"],
        ["Cap fill + overflow to Investment; drawn-down refills first", "Pass"],
        ["Buffer auto-covers overspend; leftovers -> Emergency then Investment", "Pass"],
        ["Manual override replaces caps; buffer/emergency stay auto", "Pass"],
    ],
)
h(2, "19.2 In-browser checks")
table(
    ["Check", "Result"],
    [
        ["USD x Conv -> INR -> Partner 45% / My Share 55%", "Pass"],
        ["Mark Received -> Received Date auto = today -> caps fill", "Pass"],
        ["Status colours/tags, Sort + Status filter, Received-by-month", "Pass"],
        ["Day list (today on top) + day detail add/delete + notes", "Pass"],
        ["Budget tab auto box + manual override", "Pass"],
        ["Net saved = available - spent", "Pass"],
        ["Project export -> valid 2-tabs-per-month .xls", "Pass"],
        ["Setup -> data encrypted at rest (iv:ciphertext, no plaintext)", "Pass"],
        ["Lock/reload -> Unlock screen; wrong password rejected", "Pass"],
        ["Correct password -> decrypts, data intact", "Pass"],
        ["Forgot-password reset -> fresh setup re-encrypts", "Pass"],
        ["Backup reminder shows after setup, not on unlock", "Pass"],
        ["Loads & runs offline with the server stopped; zero external calls", "Pass"],
    ],
)

# ===========================================================================
h(1, "20. Deployment (GitHub Pages, install)")
p("The mobile app must be served from a secure context (https or localhost) — required for both "
  "the service worker AND the Web Crypto used by the lock layer. Recommended: GitHub Pages.")
numbers([
    "Push the repo and enable Pages (Settings -> Pages -> deploy from a branch -> root).",
    "Open `https://<user>.github.io/<repo>/evalue_mobile/` on the phone (keep the trailing slash).",
    "Browser menu -> Add to Home screen / Install app; create your password.",
    "Launch from the icon — it runs fully offline; you unlock with your password each time.",
])
p("Free-plan Pages needs a public repo to publish; you can switch it private after installing. "
  "Local test: `cd evalue_mobile && python3 -m http.server 8099`.")

# ===========================================================================
h(1, "21. Usage guide")
numbers([
    "First open -> create your master password (the backup reminder appears).",
    "Add -> Earned -> create a project; add a work row; type USD + Conv. Rate.",
    "When the payment lands, set Status -> Received — its month's budget caps fill automatically.",
    "Add -> Expense -> open today -> log spends with a note; overspend is covered from the buffer.",
    "Dashboard -> watch Net saved, the pools, Emergency and Investment update.",
    "Data -> export a backup, set the Emergency cap, or Lock now.",
])

# ===========================================================================
pagebreak()
h(1, "22. Edge cases, gotchas & the timing model")
table(
    ["Situation", "What happens"],
    [
        ["A task is Pending / Under Processing", "Funds nothing until marked Received"],
        ["Mark a task Received", "Received Date auto-sets to today; that month's pools fill"],
        ["Received Date in a later month", "Funds that later month, not the work month"],
        ["Spend over a category cap", "Auto-drawn from the buffer; if buffer empty, shows uncovered"],
        ["Emergency at cap", "New 50% inflow spills to Investment"],
        ["Manual budget set for a month", "Overrides the auto caps for that month only"],
        ["Net saved goes negative", "Spent beyond budget + buffer for the period"],
        ["Forget the master password", "On-device data is unrecoverable; Reset + Import a backup to recover"],
        ["Open app fresh / after close", "Re-locks; you enter the password each time"],
    ],
)

# ===========================================================================
h(1, "23. Known limitations & deferred items")
bullets([
    "**Emergency withdrawals** are not implemented yet (deferred). The fund only fills; the "
    "engine already supports refill-to-cap once withdrawals are added.",
    "**Forgetting the password loses on-device data** (no backdoor) — mitigated by Export.",
    "**Phone and PC don't auto-sync** — by design; bridge with Import / Export.",
    "**The desktop dashboard** lacks the earnings / money-engine / lock features (mobile-only).",
    "**Template 2 overrides** don't change the budget (the engine uses the received work log).",
    "**Biometric unlock / auto-lock timer / change-password** are not built yet (easy follow-ups).",
])

# ===========================================================================
h(1, "24. Roadmap & future plans")
h(2, "24.1 Done")
bullets([
    "Freelance projects, Templates 1 & 2, the USD->INR->45/55 chain, status tracking.",
    "The earnings-driven money engine (received-date timing, 33/22/45, buffer auto-cover, "
    "emergency waterfall, leftover sweep, manual override, net position) — pure & unit-tested.",
    "Day-based expenses with notes; the Budget tab; live emergency balance.",
    "Sort + status filter + received-by-month; spreadsheet export; JSON Import/Export.",
    "**Master-password lock + AES-GCM encryption at rest, with a setup backup reminder.**",
    "Bespoke logo; fully offline PWA.",
])
h(2, "24.2 Next candidates")
bullets([
    "**Emergency withdrawals**; **biometric unlock** (WebAuthn); **auto-lock timer**; "
    "**change-password**.",
    "**Phone<->PC sync** over a private tunnel or same Wi-Fi.",
    "**Configurable split percentages** as settings.",
    "**Investment / tax dashboards** and longer-horizon analytics.",
])

# ===========================================================================
h(1, "25. Glossary")
table(
    ["Term", "Meaning"],
    [
        ["After Bonus", "My Share + Bonus — split 30/50/20"],
        ["Personal (20%)", "Funds spending: 25 budget / 25 buffer / 50 emergency-invest"],
        ["Budget pool / Buffer", "25% of received Personal each; buffer auto-covers overspend"],
        ["Emergency fund", "Fills from 50% of Personal toward a cap; overflow -> Investment; carries forward"],
        ["Received Date", "When a payment landed; its month decides which pool it funds"],
        ["Net saved", "Available (budget + buffer) minus spent — reverse of spending"],
        ["Master password / verifier", "Locks the app; only a one-way verifier is stored"],
        ["AES-GCM / PBKDF2", "Encryption at rest / the password-to-key derivation"],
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
├── evalue_mobile/            ← the offline, encrypted app (PWA)
│   ├── index.html
│   ├── manifest.webmanifest  ·  sw.js  (cache evalue-v15)
│   ├── css/{fonts.css, style.css}
│   ├── fonts/inter.woff2                 (~48 KB, bundled)
│   ├── js/
│   │   ├── vendor/chart.umd.min.js       (~204 KB, bundled, no CDN)
│   │   ├── seed.js           ← empty (fresh start)
│   │   ├── crypto.js         ← lock + AES-GCM encryption (Web Crypto)
│   │   ├── finance.js        ← the money engine (pure, unit-tested)
│   │   ├── xlsx.js           ← SpreadsheetML export (no deps)
│   │   ├── store.js          ← encrypted localStorage data layer
│   │   └── app.js            ← UI controller + charts + lock flow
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
        ["--accent / purple", "#6ea8ff / #b07cff", "Primary blue / logo gradient end, Extra"],
        ["Food / Travel / Extra", "#f6b73c / #4aa8ff / #b07cff", "Category colours"],
        ["--good / --bad / --food(warn)", "#34d399 / #fb7185 / #f6b73c", "Received & positive / Pending & overspend / Processing"],
    ],
)

h(1, "Appendix D — complete reference")
h(2, "D.1 Lock & encryption (js/crypto.js, js/store.js)")
table(
    ["Item", "Detail"],
    [
        ["crypto: pbkdf2 / hashMaster / verifyMaster", "PBKDF2-HMAC-SHA256 (200k); one-way verifier"],
        ["crypto: deriveAesKey / encryptJSON / decryptJSON", "AES-GCM at rest (iv:ciphertext)"],
        ["store: isInitialised / isUnlocked", "Has a password set / is currently unlocked"],
        ["store: createMaster / unlock / lock / factoryReset", "Set password / open / re-lock / forgot-reset"],
    ],
)
h(2, "D.2 Finance engine (js/finance.js)")
table(
    ["Item", "Detail"],
    [
        ["compute(data, settings, currentMonth)", "perMonth pools, current, emergency, investTotal, taxTotal, receivedByMonth"],
        ["Splits / Funding", "30/20/50; Personal 25/25/50; Budget 33/22/45; Received-date month, no shift"],
        ["Waterfall / Leftovers", "Emergency to cap -> Investment; completed-month sweep Emergency then Investment"],
    ],
)
h(2, "D.3 Store data functions (js/store.js)")
table(
    ["Function", "Action"],
    [
        ["addExpense / deleteExpense", "Add {amount, note} / remove"],
        ["createProject / addLogRow / updateLogCell / deleteLogRow", "Projects + Template 1 (auto 45/55, USD x conv, received-date auto)"],
        ["updateAllocationCell / recomputeAllocation", "Template 2 overrides"],
        ["setAllotment / setSetting", "Manual budget / emergency cap & opening balance"],
        ["exportJSON / importJSON / resetToSeed / wipe", "Backup / restore / clear"],
    ],
)
h(2, "D.4 Work-log columns (Template 1)")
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
