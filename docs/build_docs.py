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
subtitle("Complete documentation · Offline, encrypted mobile app (freelancing, budgets & pools) · 2026-06-14")

p("This document is the single, complete reference for the Evalue app. Evalue is a "
  "personal-finance app built around freelancing income: it records what you earn per project, "
  "splits each received payment into tax / investment / personal pots, derives a monthly "
  "spending budget from the money you have actually **received**, and then protects that budget "
  "with a multi-stage **overspend cascade** — a category over its cap is covered first from a "
  "buffer, then from the other categories' unspent budget (pro-rata), then from an emergency "
  "fund (which also lends a small per-category survival allowance), and anything still uncovered "
  "is carried to next month as debt. It all runs offline on the phone, behind a **master-password "
  "lock with the data encrypted at rest**. This reference covers the data model, the security "
  "layer, the money engine rule-by-rule, the UI, how it was tested, and how to run and deploy "
  "it. Note: the earlier sample data was placeholder and has been removed; the app starts fresh "
  "from June 2026.")

# ---- Contents ----
h(1, "Contents")
numbers([
    "Overview (what Evalue is, in one minute)",
    "The data model (Evalue's stored state)",
    "Fresh start — the placeholder data was removed",
    "The app — structure & navigation",
    "Security — the password lock & encryption at rest",
    "The freelancing / earnings module (projects, Templates 1 & 2)",
    "The money engine — every rule (splits, the overspend cascade, carry-forward)",
    "The dashboard — KPIs, earnings, budget & pools (with cascade visuals), charts",
    "Expenses — the day list, sort & month filter, notes & a day's detail",
    "The Budget tab — auto budget, manual override & month notes (manual + auto-log)",
    "Settings & the emergency fund",
    "Exporting project data to a spreadsheet",
    "Data, backup & sync (Import / Export)",
    "The logo",
    "Offline / PWA mechanics",
    "Testing — engine unit tests + in-browser checks",
    "Deployment (GitHub Pages, install; the Android APK build & signing)",
    "Usage guide",
    "Edge cases, gotchas & the timing model",
    "Known limitations & deferred items",
    "Roadmap & future plans",
    "Glossary",
    "Appendix A — file tree & sizes",
    "Appendix B — useful commands",
    "Appendix C — colour palette & design tokens",
    "Appendix D — complete reference (functions, columns)",
])

# ===========================================================================
pagebreak()
h(1, "1. Overview (what Evalue is, in one minute)")
p("Evalue answers two questions for a freelancer: **how much have I actually made, and how "
  "much can I safely spend?** You log freelance work in project folders; when a payment lands "
  "you mark it **Received**. Received money is split — **30% Tax, 50% Invest, 20% Personal** — "
  "and the Personal slice is split again into a **monthly spending budget, a buffer, and an "
  "emergency-fund top-up**. Day-to-day spending draws against that budget; if a category goes "
  "over, the **overspend cascade** covers it — buffer first, then the other categories' unspent "
  "budget, then the emergency fund, with anything left carried to next month.")
p("Everything runs on the phone, fully offline. The whole dataset is **encrypted at rest** and "
  "the app opens behind a **master password**. It is an installable Progressive Web App.")

# ===========================================================================
h(1, "2. The data model (Evalue's stored state)")
p("Everything Evalue knows lives in one object, stored **encrypted** under "
  "`localStorage[\"evalue_data\"]` (an AES-GCM blob `iv:ciphertext`), with a small unencrypted "
  "meta record `localStorage[\"evalue_meta\"]` holding the salts + a one-way password verifier. "
  "Its shape (decrypted):")
code(
"""{
  "data_by_date": {
    "DD/MM/YYYY": {
      "Food":   [ { "amount": <num>, "note": "<text>" }, ... ],
      "Travel": [ ... ], "Extra": [ ... ]
    }, ...
  },
  "monthly_allotment": { "MM/YYYY": { "Food": <int>, "Travel": <int>, "Extra": <int> } },
  "saved_section": { "MM/YYYY": <num> },        // legacy, unused by the app
  "earnings": {
    "projects": [ {
        "id": <int>, "name": "<text>", "created": "DD/MM/YYYY",
        "log":        [ <Template-1 row>, ... ],
        "allocation": [ <Template-2 row>, ... ]
    }, ... ],
    "nextId": <int>
  },
  "transfers": [ { "id": <int>, "date": "DD/MM/YYYY",
                   "from": "Tax"|"Invest"|"Emergency",
                   "to": "Budget"|"Food"|"Travel"|"Extra"|"Emergency"|"Invest"|"Tax",
                   "amount": <num>, "note": "<text>" }, ... ],
  "nextTransferId": <int>,
  "month_notes": {
    "MM/YYYY": {
      "manual": "<your own note for the month>",
      "auto":   [ { "date": "DD/MM/YYYY", "sig": "<state hash>", "text": "<rebalance log>" }, ... ]
    }, ...
  },
  "settings": { "emergencyCap": 50000, "emergencyStart": 0, "insurancePerCat": 500 }
}""")
table(
    ["Key (localStorage)", "Meaning"],
    [
        ["evalue_data", "The whole object above, AES-GCM encrypted (iv:ciphertext)."],
        ["evalue_meta", "Unencrypted: master_salt, master_verifier (one-way), enc_salt, iterations."],
        ["data_by_date", "Expenses per day per category; each entry is {amount, note}."],
        ["monthly_allotment", "Only holds MANUAL budget overrides; the normal budget is computed from earnings."],
        ["saved_section", "Legacy; no longer used."],
        ["earnings.projects[]", "Project folders, each with a work log (Template 1) + allocation (Template 2)."],
        ["transfers", "Manual fund moves: money taken OUT of Tax / Invest / Emergency and placed in the budget (or one category), another pool, or emergency. Dated, so a past-month snapshot only sees the moves that had happened by then."],
        ["month_notes", "Per month: your MANUAL note + an AUTO log of each budget rebalance (date + text)."],
        ["settings", "Emergency-fund cap (the 'min-max'), opening balance, and the per-category survival allowance (insurancePerCat, default Rs.500)."],
    ],
)

h(2, "2.1 Template 1 — the work log (15 columns)")
table(
    ["Column", "Meaning / behaviour"],
    [
        ["Month / Date", "MM/YYYY (auto from Date) / the work date (DD/MM/YYYY)"],
        ["Project / Task ID / Task No.", "Labels (Project defaults to the folder name)"],
        ["Rate/hr, Hours", "Informational only — NEVER used in any calc (Hours is free text)"],
        ["USD / Conv. Rate / INR Received", "USD × Conv. Rate -> INR Received (auto, editable)"],
        ["Partner Share / My Share", "Auto = 45% of INR / 55% of INR (editable)"],
        ["Bonus", "Added to your share"],
        ["Received Date", "When the payment LANDED. Auto-set to today when Status -> Received. Its month decides which pool the money funds."],
        ["Status", "Received / Pending / Under Processing"],
    ],
)
h(2, "2.2 Template 2 — the allocation sheet (6 columns)")
table(
    ["Column", "Formula"],
    [
        ["Date / My Share / After Bonus", "A dated task; sum of My Share; After Bonus = My Share + Bonus"],
        ["Tax (30%) / Personal (20%) / Invest (50%)", "Shares of After Bonus (auto, override-able)"],
    ],
)

# ===========================================================================
h(1, "3. Fresh start — the placeholder data was removed")
p("Earlier builds shipped with ~158 days of sample data. That dummy data has been **deleted**. "
  "The app now seeds **empty** (`js/seed.js` holds no records) and begins from **June 2026** — "
  "every figure you see is real. Carry data in via the Data tab's Import; start over with Wipe.")

# ===========================================================================
pagebreak()
h(1, "4. The app — structure & navigation")
p("Evalue is a Progressive Web App: static HTML/CSS/JS, installable to the home screen, fully "
  "offline. It opens behind a lock screen (section 5); once unlocked, a bottom bar has three "
  "destinations, the Add destination has a three-way toggle, and two deeper detail views open "
  "from it.")
table(
    ["Destination", "Contents"],
    [
        ["Dashboard", "KPIs (incl. Net saved), the Freelance-earnings card, the Budget & pools card, the charts."],
        ["Add -> Earned", "The project folder list (default). Create / open / rename projects; sort & filter."],
        ["Add -> Expense", "A day list (today on top) with Date/Amount sort + month filter, and '+ New' for any date."],
        ["Income -> Budget & moves", "The Move-money card (live pool balances + a dated transfer form + the move list), this month's auto-computed budget box, a manual override form, and the Month-notes card (manual + auto-log)."],
        ["Data", "Export (JSON & spreadsheet), Import, Emergency settings, Lock now, Reset / Wipe."],
        ["Project detail", "Editable title + Template 1 work log + Template 2 allocation grids."],
        ["Day detail", "Add-expense form + that day's entries + delete-the-whole-day button."],
    ],
)

# ===========================================================================
pagebreak()
h(1, "5. Security — the password lock & encryption at rest")
p("The app is gated by a **master password** and stores **all data encrypted** on the phone. "
  "Implemented in `js/crypto.js` with the browser's Web Crypto — which the installed PWA "
  "(https) and local testing (localhost) both provide.")
h(2, "5.1 How it works")
bullets([
    "**Key derivation:** PBKDF2-HMAC-SHA256, 200,000 iterations.",
    "**Encryption at rest:** the whole dataset is encrypted with **AES-GCM**; `evalue_data` "
    "holds `iv:ciphertext`, never plain JSON.",
    "**The password is never stored** — only a one-way **verifier** (a PBKDF2 hash with its own "
    "salt) is kept, to check the password on unlock.",
    "**Separate keys:** the AES key is derived with a DIFFERENT salt from the verifier, so the "
    "verifier can never be used to decrypt the data.",
    "**Key in memory only:** the key is forgotten on lock or close — so the app **re-locks "
    "every time you open it** and asks for the password.",
])
h(2, "5.2 Screens & controls")
bullets([
    "**Setup** (first run) — create the password (min 6 chars).",
    "**Unlock** (every open) — a wrong password is rejected; the right one decrypts the data.",
    "**Lock now** — a button in the Data tab locks immediately.",
    "**Forgot password? Reset** — wipes the encrypted data + password so a NEW password can be "
    "set. An escape hatch, not recovery: the old data is unrecoverable.",
])
h(2, "5.3 The backup reminder")
p("Real encryption has no backdoor, so **forgetting the password means the on-device data "
  "cannot be recovered**. Right after the password is created, a one-time modal reminds you to "
  "**export a backup** (the export is plain text, so it survives a forgotten password). The "
  "recovery path is: Reset -> set a new password -> Import your last backup.")
h(2, "5.4 Privacy")
p("The app makes **zero external network calls**, so nothing ever leaves the phone, and the "
  "data at rest is encrypted. Trade-off: there is no automatic cloud backup — you own the "
  "backup via Export.")

# ===========================================================================
pagebreak()
h(1, "6. The freelancing / earnings module (projects, Templates 1 & 2)")
h(2, "6.1 Projects")
p("Each engagement is a **project folder**. **Tap the project name in its header to rename it "
  "inline** — it becomes editable in place (Enter or tapping away saves, Esc cancels); the "
  "rename also keeps each work-log row's Project label in sync. Nothing changes unless you "
  "actually edit it.")
p("Every card in the list summarises the project's payment situation at a glance:")
bullets([
    "**Left line — task counts:** **N received** (green) · **N processing** (yellow) · "
    "**N pending** (red) · **since <date>**, where the date is the EARLIEST task date in the "
    "log (falling back to the project's creation date if no task has a date yet).",
    "**Right amount:** once **any** task is Received it shows the **received total** (My Share + "
    "Bonus of the received tasks) in green; if nothing is received yet it shows the "
    "**outstanding total**, coloured by what is owed.",
    "**Right tag:** the **latest received date - Received** (green) when money is in; otherwise "
    "the outstanding status.",
])
table(
    ["Project state", "Right amount", "Colour", "Tag"],
    [
        ["Any task Received", "Received total only", "Green", "<latest received date> - Received"],
        ["All Pending", "Outstanding total", "Red", "- Pending"],
        ["All Under Processing", "Outstanding total", "Yellow", "- Processing"],
        ["Mix of Processing + Pending", "Outstanding total", "Orange", "- Processing + Pending"],
        ["No tasks at all", "Rs.0", "Muted", "- no tasks"],
    ],
)
p("The 'latest received date' is the MAX over the received tasks only, and the received total "
  "ignores still-pending / processing tasks — so a part-paid project shows what has actually "
  "landed, while a not-yet-paid project shows what it is worth.")
p("**Sort** by Date, Duration, Amount or Month (asc/desc). **Filter** by status with a "
  "separate dropdown. Sorting by **Month** adds a 'Received by month' summary of what landed "
  "each month.")
h(2, "6.2 The calculation chain (Template 1)")
p("Enter **USD** and the **Conversion Rate**; everything else cascades (each still editable):")
code(
"""USD x Conv. Rate         -> INR Received
INR Received x 45%       -> Partner Share
INR Received - Partner   -> My Share        (= 55% of INR)
My Share + Bonus         -> After Bonus""")
h(2, "6.3 The allocation (Template 2)")
p("Per date, After Bonus splits **Tax 30% / Personal 20% / Invest 50%** (auto, override-able; "
  "overrides survive log edits). The budget engine reads the **Received work log** directly, so "
  "Template 2 is a per-date breakdown reference — the pools always reflect real received money.")

# ===========================================================================
pagebreak()
h(1, "7. The money engine — every rule (the heart of Evalue)")
p("A pure, unit-tested module (`js/finance.js`) with no DOM or storage. Given the data and "
  "settings, it produces each month's pools and the running balances.")
h(2, "7.1 Splits")
bullets([
    "**After Bonus -> Tax 30% · Invest 50% · Personal 20%.**",
    "**Personal -> Budget 25% · Buffer 25% · Emergency/Invest 50%.**",
    "**Budget pool -> Food 33% · Travel 22% · Extra 45%** (Extra padded for exam / submission "
    "seasons).",
])
h(2, "7.2 Timing — a payment funds the month it is RECEIVED")
p("Only **Received** payments fund anything. A payment is allocated to the month of its "
  "**Received Date** — work on 23 May approved on 2 June funds the **June** pool. There is no "
  "previous-month shift. If a payment is not received before a month ends, it falls into the "
  "later month it is actually received.")
h(2, "7.3 Budget pool & caps")
bullets([
    "**Budget pool (month M)** = 25% of the Personal received in M, split **Food 33 / Travel 22 "
    "/ Extra 45** — these per-category amounts are the caps.",
    "**Buffer pool (month M)** = 25% of the Personal received in M — a separate cushion that the "
    "cascade (below) draws on first when any category goes over.",
])
h(2, "7.4 The overspend cascade")
p("When a category is spent past its cap, the shortfall is covered IN THIS ORDER. Each step "
  "only runs if the previous one couldn't cover it all:")
numbers([
    "**Buffer** draws down to absorb the overspend (across all over-cap categories together).",
    "**Cross-category cover:** the OTHER categories' unspent budget chips in, each contributing "
    "**pro-rata to its own leftover** (e.g. with leftovers Rs.4,000 and Rs.2,000, a Rs.4,000 "
    "shortfall is split Rs.2,666.67 + Rs.1,333.33). On the dashboard the amount a category lends "
    "out is shown in **green**.",
    "**Emergency rescue:** if the buffer and the other categories were ALL exhausted and a "
    "deficit still remains, the **emergency fund** is tapped to bring every category back to "
    "zero — draining to Rs.0 if it must.",
    "**Survival allowance:** in that same emergency-rescue case, on the LIVE current month only, "
    "Evalue also reserves a **Rs.500 per category** survival allowance from emergency (a fixed "
    "constant, one rescue per month) so you can still spend a little before month-end; any of it "
    "left unspent flows back to emergency at month-end.",
    "**Carry-forward debt:** anything STILL uncovered after emergency is split **evenly across "
    "the three categories** and carried into next month as debt.",
])
p("**Clearing carried debt next month:** an incoming debt is paid first from the next month's "
  "**budget** allocations, then its **buffer**, then its **emergency** fund — in that order. "
  "Whatever still can't be cleared rolls forward again.")
h(2, "7.5 Emergency fund (the waterfall)")
bullets([
    "Each month the **50% of Personal** first tops the **Emergency fund** toward its **cap** "
    "(setting; default Rs.50,000).",
    "Whatever is over the cap **spills into Investment**; a drawn-down fund **refills to the "
    "cap first**.",
    "Beyond filling, the fund is also **tapped by the cascade** (step 3-4 above) and to clear "
    "**carried debt** — so it can fall as well as rise.",
    "The balance **carries forward**; an **opening balance** setting seeds prior savings.",
])
h(2, "7.6 Leftovers, manual override & net position")
bullets([
    "For **completed** months, unspent budget + leftover buffer (and any unspent survival "
    "allowance) sweep **to Emergency first**, then **to Investment**.",
    "A **manual budget** for a month replaces that month's auto caps; buffer and emergency stay "
    "auto (and carried debt for a manual month comes out of buffer/emergency, not the fixed caps).",
    "**Net saved** = available (budget + buffer) − spent over the period — the reverse of "
    "spending; it can go negative if you overspend beyond the buffer.",
])
h(2, "7.7 Moving money between pools (manual transfers)")
p("Tax, Investment and Emergency are real balances, not locked buckets — **Income → Move money** "
  "takes money out of one pool and places it somewhere usable. This is what keeps the tally "
  "honest: if no tax turns out to be due, free the tax reserve; if the invest pot had to pay "
  "bills, move it into that month's budget so the spend is covered instead of the net position "
  "going negative.")
bullets([
    "**Out of:** Tax reserve · Investment · Emergency fund.",
    "**Into:** this month's budget (split Food 33 / Travel 22 / Extra 45, exactly like the auto "
    "pool), a single category (Food / Travel / Extra, which raises just that cap), another pool "
    "(Tax / Invest / Emergency), or the emergency fund.",
    "**Dated**: a transfer applies to the month of its date, as that month opens — and each "
    "month's Tax/Invest accrual lands first, so money received this month is movable the same "
    "month.",
    "**Clamped**: a move can never exceed what its source holds at that point (the form tells you "
    "the live balances; an over-request moves only what is there).",
    "**Into the emergency fund** obeys the cap — anything over it spills into Investment, the "
    "same rule as the monthly inflow.",
    "**Moving into the budget raises that month's caps**, so the money covers bills and shows up "
    "as available in the net position; it can also clear carried debt first (auto months).",
    "Every move is listed on the Income tab (newest first) with a **delete** that puts the money "
    "back where it came from. Moves travel with your backup, and merging an import never "
    "duplicates one.",
])

# ===========================================================================
pagebreak()
h(1, "8. The dashboard — KPIs, earnings, budget & pools, charts")
p("The dashboard recomputes every time it is opened.")
table(
    ["Element", "Shows"],
    [
        ["KPI: Total spent / Avg per day", "Spend over the range; average + top category"],
        ["KPI: Net saved", "Available (budget + buffer) − spent (reverse of spending)"],
        ["KPI: Invested", "The running Investment pot (marked 'movable' — see 7.7)"],
        ["Freelance-earnings card", "Received / Pending / Processing / Received-this-month (by received date)"],
        ["Budget & pools card", "Per-category caps vs spend with the overspend cascade (8.2); Buffer, Emergency, Investment, Tax, plus Moved-in / Moved-out tiles when transfers ran this month, and a Carried-debt tile when debt rolls forward"],
        ["Charts", "Spending over time, Cumulative, Category split, Net position by month, Budget vs actual, Spend by month & category"],
    ],
)
h(2, "8.1 Date range & monthly snapshots")
p("A selector (top-right) scopes the dashboard: **All time**, **Last 3 months**, **This month**, "
  "or **Monthly**. Choosing **Monthly** reveals a second dropdown listing every **completed** "
  "month that has data, newest first — the current month is excluded (it is already the live "
  "view). The moment the device clock rolls into a new month, the month that just ended appears "
  "in that list.")
p("Picking a month turns the whole dashboard into an **end-of-month snapshot** — what everything "
  "looked like at 11:59pm on that month's last day, just before the month-end sweep. Per-day "
  "charts, the KPIs, the earnings card and the budget pools show that month only; the running "
  "totals (Invested, Emergency, Received) are computed **as of the end of that month** — later "
  "expenses and payments received in a later month are excluded; and the trend charts show "
  "history **through** that month. Leaving Monthly mode restores the live view.")
h(2, "8.2 The overspend cascade on the Budget & pools card")
p("Each category bar visualises where its money went, and the card narrates the cascade (7.4) "
  "step by step. There are three display states:")
bullets([
    "**Normal:** the bar shows **own spending in the category's colour**, the amount **given "
    "away to cover an overspend in green**, and the **leftover blank** for later. The right-hand "
    "tally is **(spent + given) / cap**, and the line reads e.g. 'gave Rs.2,667 to cover "
    "overspend - Extra · Rs.1,333 left'. An over-cap category reads 'over Rs.X — auto-covered · "
    "Rs.0 left'.",
    "**Emergency rescue (survival reset):** when emergency had to step in, every category resets "
    "to its **Rs.0 / Rs.500 survival** allowance ('Rs.500 survival left · unspent returns to "
    "emergency').",
    "**Carried debt:** when even emergency is drained, each category shows its **even share of "
    "the carried shortfall** in red (e.g. -Rs.7,000) with the **spent / cap** still shown "
    "beneath, and 'carried to next month'.",
])
p("Below the bars an **info panel** ('Over budget — auto-rebalanced') lists each step that ran "
  "— carried-debt cleared, buffer absorbed, categories chipped in (with who gave what), "
  "emergency rescued, survival reserved, and anything still uncovered. When the **emergency "
  "fund is actually tapped**, a one-time **popup** also explains the rescue. Every such event is "
  "stamped into that month's **auto-log** (section 10).")

# ===========================================================================
h(1, "9. Expenses — the day list, sort & filter, notes & a day's detail")
p("The Expense tab is a **day list** — one card per day, **today always on top**, each showing "
  "that day's total and entry count. **'+ New'** creates an expense for **any date**: it asks "
  "for the date (pre-filled with today, but editable to any past or future day, validated as a "
  "real DD/MM/YYYY) and opens that day. Tap an existing day for its detail: an add-expense form "
  "(category, amount and a **note** for what it was for) plus that day's entries, each "
  "deletable. A **delete (trash) button in the day's header removes the whole day** — useful "
  "when you have cleared all of a day's entries but the empty day still lingers in the list. "
  "(Today's row always stays, so deleting it just clears its entries; any other day disappears "
  "completely.)")
p("**Sort & filter** (mirroring the Earned section's controls): **Sort** the day list by "
  "**Date** or **Amount**, with a **descending / ascending** toggle; and **filter by month** "
  "via a dropdown listing every month that has expenses (newest first) plus 'All months'. "
  "Filtering to a past month hides today's row; 'All months' or the current month keep it "
  "available to log against.")

# ===========================================================================
h(1, "10. The Budget tab — auto budget, manual override & month notes")
p("A box shows **this month's budget**, auto-computed from the Personal received this month "
  "(total + per-category caps with spend/over indicators), updating itself as payments arrive. "
  "Below it, a form **manually overrides** the caps for a month, with 'Back to auto'.")
h(2, "10.1 Month notes (manual + auto-log)")
p("A **Month notes** card holds two things for the current month, both saved with your data "
  "(and included in the JSON backup under `month_notes`):")
bullets([
    "**Manual note** — a free-text box for anything you want to record about the month (e.g. "
    "'laptop died, hence the Extra blowout'). Saved with the **Save note** button.",
    "**Auto log** — a dated, read-only history that Evalue stamps automatically every time the "
    "month's budget **rebalance state changes** (a breach, an emergency rescue, debt carried or "
    "cleared). It is de-duplicated by a state signature, so re-opening the dashboard never "
    "spams it; a genuinely new situation adds a new line. Newest entry first.",
])

# ===========================================================================
h(1, "11. Settings & the emergency fund")
p("In the Data tab, the **Emergency fund** card shows the **live balance** (opening + "
  "auto-accumulated, against the cap) with a progress bar, and explains it fills itself from "
  "50% of each month's Personal. Two editable fields are the **limits**, not the balance:")
bullets([
    "**Cap** — the 'min-max' ceiling (default Rs.50,000).",
    "**Opening balance** — what you had saved BEFORE Evalue (a one-time seed; default 0). The "
    "monthly inflow is computed live, not written back into this field.",
])
p("A third limit, the **per-category survival allowance** (`insurancePerCat`, default "
  "**Rs.500**) used by the emergency rescue (7.4), is a fixed constant in the engine; it lives "
  "in `settings` but is not yet exposed as an editable field.")

# ===========================================================================
h(1, "12. Exporting project data to a spreadsheet")
p("The Data tab downloads the project data as a spreadsheet. Spreadsheets cannot nest "
  "'sub-sheets', so the structure is **two tabs per month**: **'<Month> Log'** (Template 1, "
  "every task entry) and **'<Month> Eval'** (Template 2, the allocations). It is generated as a "
  "single SpreadsheetML 2003 `.xls` (no library, fully offline) that opens with real tabs in "
  "Excel, Google Sheets and LibreOffice.")

# ===========================================================================
h(1, "13. Data, backup & sync (Import / Export)")
bullets([
    "**Export** the full state as a JSON backup (download or copy), or the projects as `.xls`. "
    "A one-time reminder to export appears right after you set your password.",
    "**Import** a JSON file or pasted text — Replace all, or Merge (incoming wins per "
    "day / month / project name).",
    "**Reset to seed** (empty) or **Wipe all** to clear the data (keeps the password).",
    "Everything stays on the phone; a backup is the only copy off-device.",
])

# ===========================================================================
h(1, "14. The logo")
p("A **summation sign (Sigma)** standing in for the 'E' of Evalue, with **two vertical bars "
  "dropping through it** like a dollar sign — money without a national currency symbol. White "
  "on the blue->purple gradient. It is an inline SVG in the headers and PNG app icons "
  "(192 / 512 / maskable-512).")

# ===========================================================================
pagebreak()
h(1, "15. Offline / PWA mechanics")
bullets([
    "A **service worker** (`sw.js`, cache `evalue-v28`) pre-caches the whole app shell on first "
    "load and serves it cache-first — fully offline thereafter.",
    "Everything is **bundled locally** — Chart.js (`js/vendor/`), the Inter font (`fonts/`), all "
    "CSS/JS — so the app makes **zero external network calls**.",
    "Data lives in **localStorage, encrypted** (the seed is empty).",
    "Bump `CACHE_VERSION` whenever a cached file changes; installed clients pick up the new "
    "version (a reload or two for the service worker to swap in).",
])

# ===========================================================================
h(1, "16. Testing — engine unit tests + in-browser checks")
p("The money engine was unit-tested as a pure function, and every UI flow — including the lock "
  "layer — was driven in a real browser. All checks passed.")
h(2, "16.1 Engine unit tests (finance.js)")
table(
    ["Scenario", "Result"],
    [
        ["Splits: budget 25% / 33-22-45, buffer 25%, emergency 50%", "Pass"],
        ["Received-only: Pending / Processing fund nothing", "Pass"],
        ["Received-date timing (work May, received June -> June pool; later -> later month)", "Pass"],
        ["Cap fill + overflow to Investment; drawn-down refills first", "Pass"],
        ["Cascade: buffer absorbs; others cover within buffer -> no emergency, no survival", "Pass"],
        ["Cascade: cross-category cover is pro-rata to each helper's leftover", "Pass"],
        ["Cascade: emergency rescue zeroes the deficit + reserves Rs.500/category survival", "Pass"],
        ["Cascade: emergency drained -> shortfall split evenly & carried; next month clears via budget->buffer->emergency", "Pass"],
        ["Leftovers (incl. unspent survival) -> Emergency then Investment", "Pass"],
        ["Manual override replaces caps; buffer/emergency stay auto", "Pass"],
    ],
)
h(2, "16.2 In-browser checks")
table(
    ["Check", "Result"],
    [
        ["USD x Conv -> INR -> Partner 45% / My Share 55%", "Pass"],
        ["Mark Received -> Received Date auto = today -> caps fill", "Pass"],
        ["Status colours/tags, Sort + Status filter, Received-by-month", "Pass"],
        ["Project card: received vs outstanding total + count colours + latest received date", "Pass"],
        ["Inline rename a project (tap the title)", "Pass"],
        ["Day list (today on top) + day detail add/delete + notes", "Pass"],
        ["Expense sort (Date / Amount, asc/desc) + month filter", "Pass"],
        ["New expense for any date ('+ New'); delete a whole day", "Pass"],
        ["Cascade visuals: green given-portion, survival reset, carried-debt rows", "Pass"],
        ["Emergency-rescue popup fires (and only) when emergency is tapped", "Pass"],
        ["Month notes: manual save + dedup'd auto-log of rebalances", "Pass"],
        ["Monthly snapshot: completed-month picker; figures computed as of month-end", "Pass"],
        ["Budget tab auto box + manual override; Net saved = available - spent", "Pass"],
        ["Project export -> valid 2-tabs-per-month .xls", "Pass"],
        ["Setup -> data encrypted at rest (iv:ciphertext, no plaintext)", "Pass"],
        ["Lock/reload -> Unlock screen; wrong password rejected; right decrypts", "Pass"],
        ["Forgot-password reset -> fresh setup re-encrypts; backup reminder after setup", "Pass"],
        ["Loads & runs offline with the server stopped; zero external calls", "Pass"],
    ],
)

# ===========================================================================
h(1, "17. Deployment (GitHub Pages, install)")
p("The app must be served from a secure context (https or localhost) — required for both the "
  "service worker AND the Web Crypto used by the lock. Recommended: GitHub Pages.")
numbers([
    "Push the repo and enable Pages (Settings -> Pages -> deploy from a branch -> root).",
    "Open `https://<user>.github.io/<repo>/evalue_mobile/` on the phone (keep the trailing slash).",
    "Browser menu -> Add to Home screen / Install app; create your password.",
    "Launch from the icon — it runs fully offline; you unlock with your password each time.",
])
p("Free-plan Pages needs a public repo to publish; you can switch it private after installing. "
  "Local test: `cd evalue_mobile && python3 -m http.server 8099`.")

h(2, "17.1 The Android APK — builds, artifacts & one stable signing key")
p("The same web app also ships as a standalone Android APK: the contents of `evalue_mobile/` "
  "are bundled as the WebView's assets, so the phone needs no server and no network. Every push "
  "runs the test suite and, only if it passes, builds a debug APK in CI "
  "(`.github/workflows/ci.yml`). The artifact is named after its version and commit "
  "(`Evalue-<versionName>-<short sha>`, e.g. `Evalue-1.1-9f3c2ab`) so two branches can never "
  "produce a look-alike file, and the run summary repeats the branch, version, commit and "
  "signing key.")
p("**The signature is what lets a new APK upgrade the installed app instead of replacing it.** "
  "Android installs over an existing app only when the new APK carries the *same* signing key. "
  "Gradle's built-in debug key is regenerated from scratch on every CI runner, so each build "
  "used to arrive with a different signature and the only way to install it was to uninstall "
  "first — which deletes the app's private storage, i.e. the whole dataset, because everything "
  "lives in the WebView's `localStorage`.")
p("Evalue is therefore signed with **one stable key**, created once (and never committed):")
code("""bash scripts/gen-signing-key.sh          # key + secrets sheet, written OUTSIDE the repo
# then, once, from the sheet it printed ($HOME/.evalue-signing/github-secrets.txt):
sed -n '2p' ~/.evalue-signing/github-secrets.txt | gh secret set EVALUE_KEYSTORE_BASE64
sed -n '5p' ~/.evalue-signing/github-secrets.txt | gh secret set EVALUE_KEYSTORE_PASSWORD""")
p("Only the certificate's public SHA-256 fingerprint is committed "
  "(`android/app/expected-signer.sha256`); the keystore and its password live in the secrets "
  "store and outside the repo. The build takes the key from `EVALUE_KEYSTORE_PATH` / "
  "`EVALUE_KEYSTORE_PASSWORD` (CI) or from the gitignored `android/keystore.properties` "
  "(local), and `verifySigningKey` runs before every `assemble*`: it loads the keystore, hashes "
  "the certificate and **fails the build** if it does not match the committed fingerprint, "
  "because an APK signed by another key can only be installed after an uninstall — a data "
  "wipe. CI then reads the signature back out of the finished APK with `apksigner` and compares "
  "it too, so a mis-wired signing config cannot slip through with the key correct and the "
  "artifact throwaway-signed. With no key at all the build still works — it falls back to "
  "Gradle's throwaway debug key and says so loudly, in the log and in the run summary.")

# ===========================================================================
h(1, "18. Usage guide")
numbers([
    "First open -> create your master password (the backup reminder appears).",
    "Add -> Earned -> create a project; add a work row; type USD + Conv. Rate.",
    "When the payment lands, set Status -> Received — its month's budget caps fill automatically.",
    "Add -> Expense -> open today -> log spends with a note; overspend is auto-covered (buffer -> "
    "other categories -> emergency), with each step shown on the dashboard and logged in Month notes.",
    "Dashboard -> watch Net saved, the pools, Emergency and Investment update.",
    "Data -> export a backup, set the Emergency cap, or Lock now.",
])

# ===========================================================================
pagebreak()
h(1, "19. Edge cases, gotchas & the timing model")
table(
    ["Situation", "What happens"],
    [
        ["A task is Pending / Under Processing", "Funds nothing until marked Received"],
        ["Mark a task Received", "Received Date auto-sets to today; that month's pools fill"],
        ["Received Date in a later month", "Funds that later month, not the work month"],
        ["Spend over a category cap", "Covered in order: buffer -> other categories (pro-rata) -> emergency -> carried to next month"],
        ["Other categories help cover", "Their lent-out amount turns green; the rest stays blank for later"],
        ["Buffer + categories exhausted", "Emergency rescues to zero + reserves Rs.500/category survival (live month, once)"],
        ["Emergency drained too", "Remaining shortfall splits evenly across the 3 categories and carries to next month"],
        ["Carried debt next month", "Paid from that month's budget, then buffer, then emergency; any rest rolls on"],
        ["Unspent survival at month-end", "Flows back into the emergency fund"],
        ["Emergency at cap", "New 50% inflow spills to Investment"],
        ["Manual budget set for a month", "Overrides the auto caps for that month only"],
        ["Net saved goes negative", "Spent beyond budget + buffer for the period"],
        ["Forget the master password", "On-device data is unrecoverable; Reset + Import a backup to recover"],
        ["Open app fresh / after close", "Re-locks; you enter the password each time"],
    ],
)

# ===========================================================================
h(1, "20. Known limitations & deferred items")
bullets([
    "**Emergency money is taken out through transfers, not a dedicated withdrawal form** (7.7). "
    "The fund fills, is tapped automatically by the overspend cascade (rescue + survival) and to "
    "clear carried debt, and can also be moved by hand into the budget, a single category or "
    "another pool. Emergency as a *destination* still obeys the cap, with the overflow spilling "
    "to Investment.",
    "**The survival allowance is a fixed Rs.500/category** constant (in `settings.insurancePerCat`), "
    "not yet an editable field.",
    "**Carried debt / survival display** is shown for the live current month; past-month notes "
    "and logs are saved in the JSON but the Budget tab's notes card edits the current month only.",
    "**Forgetting the password loses on-device data** (no backdoor) — mitigated by Export.",
    "**No cloud sync / auto-backup** — by design; you own the backup via Export/Import.",
    "**Template 2 overrides** don't change the budget (the engine uses the received work log).",
    "**Biometric unlock / auto-lock timer / change-password** are not built yet (easy "
    "follow-ups).",
])

# ===========================================================================
h(1, "21. Roadmap & future plans")
h(2, "21.1 Done")
bullets([
    "Freelance projects, Templates 1 & 2, the USD->INR->45/55 chain, status tracking.",
    "The earnings-driven money engine (received-date timing, 33/22/45, emergency waterfall, "
    "leftover sweep, manual override, net position) — pure & unit-tested.",
    "**The overspend cascade: buffer -> cross-category (pro-rata) -> emergency rescue + "
    "Rs.500/category survival -> evenly-split carry-forward debt (cleared next month from "
    "budget -> buffer -> emergency).**",
    "**Cascade dashboard visuals: green given-away segments, the survival reset, carried-debt "
    "rows (with spent/cap), the info panel, and the emergency-rescue popup.**",
    "Day-based expenses with notes (create for any date, delete a whole day), now with "
    "**Date/Amount sort and a month filter**; the Budget tab; live emergency balance.",
    "**Per-month notes: a manual note plus an auto-log of every budget rebalance, saved in the JSON.**",
    "Project cards showing received vs outstanding totals with status-coloured counts; "
    "inline project rename; **monthly end-of-month dashboard snapshots**.",
    "Sort + status filter + received-by-month; spreadsheet export; JSON Import/Export.",
    "**Master-password lock + AES-GCM encryption at rest, with a setup backup reminder.**",
    "Bespoke logo; fully offline PWA.",
])
h(2, "21.2 Next candidates")
bullets([
    "**Manual emergency withdrawals**; **biometric unlock** (WebAuthn); **auto-lock timer**; "
    "**change-password**.",
    "**Configurable split percentages and survival allowance** as settings.",
    "**Browse past-month notes / auto-logs** in-app (currently the notes card edits the current month).",
    "**Investment / tax dashboards** and longer-horizon analytics.",
])

# ===========================================================================
h(1, "22. Glossary")
table(
    ["Term", "Meaning"],
    [
        ["After Bonus", "My Share + Bonus — split 30/50/20"],
        ["Personal (20%)", "Funds spending: 25 budget / 25 buffer / 50 emergency-invest"],
        ["Budget pool / Buffer", "25% of received Personal each; buffer is the cascade's first cover"],
        ["Overspend cascade", "Cover order for over-cap spend: buffer -> other categories -> emergency -> carried debt"],
        ["Cross-category cover", "Other categories' unspent budget lending to a deficit, pro-rata to each leftover (shown green)"],
        ["Survival allowance", "Rs.500/category lent from emergency in a rescue to last the month; unspent returns"],
        ["Carried debt", "Uncovered overspend split evenly across categories and paid from next month's budget -> buffer -> emergency"],
        ["Emergency fund", "Fills from 50% of Personal toward a cap; overflow -> Investment; also tapped by the cascade; carries forward"],
        ["Received Date", "When a payment landed; its month decides which pool it funds"],
        ["Net saved", "Available (budget + buffer) minus spent — reverse of spending"],
        ["Month notes", "Per-month manual note + auto-log of rebalances, saved in the JSON"],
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
├── README.md  ·  .gitignore
├── evalue_mobile/            ← the offline, encrypted app (PWA)
│   ├── index.html
│   ├── manifest.webmanifest  ·  sw.js  (cache evalue-v28)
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
"""# Run / test the app locally
cd evalue_mobile && python3 -m http.server 8099
# Regenerate this documentation
python3 docs/build_docs.py
# Create the one stable Android signing key (writes the secrets sheet it prints)
bash scripts/gen-signing-key.sh""")

h(1, "Appendix C — colour palette & design tokens")
table(
    ["Token", "Value", "Use"],
    [
        ["--bg / --panel", "#0b1020 / #141a2e", "App background / card background"],
        ["--accent / purple", "#6ea8ff / #b07cff", "Primary blue / logo gradient end, Extra"],
        ["Food / Travel / Extra", "#f6b73c / #4aa8ff / #b07cff", "Category colours"],
        ["--good / --bad / --food(warn)", "#34d399 / #fb7185 / #f6b73c", "Received & positive / Pending & overspend / Processing"],
        ["--orange", "#fb923c", "A project's outstanding total when it mixes Processing + Pending"],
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
        ["compute(data, settings, currentMonth)", "perMonth pools, current, emergency, investTotal, taxTotal, carryDebt, receivedByMonth"],
        ["Splits / Funding", "30/20/50; Personal 25/25/50; Budget 33/22/45; Received-date month, no shift"],
        ["Overspend cascade", "buffer -> cross-category (pro-rata) -> emergency rescue + Rs.500/cat survival -> evenly-split carried debt"],
        ["Carry-forward", "Carried debt paid next month from budget -> buffer -> emergency, in that order"],
        ["per-month fields", "caps/spend/over/surplus, bufferUsed, crossUsed/crossFrom, emerRescue, insurance, uncovered, carryIn/Out (+ByBudget/Buffer/Emergency)"],
        ["Waterfall / Leftovers", "Emergency to cap -> Investment; completed-month sweep (incl. unspent survival) Emergency then Investment"],
    ],
)
h(2, "D.3 Store data functions (js/store.js)")
table(
    ["Function", "Action"],
    [
        ["addExpense / deleteExpense / deleteDay", "Add {amount, note} / remove one entry / remove a whole day"],
        ["createProject / renameProject / deleteProject", "New folder / rename (syncs per-row label) / delete"],
        ["addLogRow / updateLogCell / deleteLogRow", "Template 1 rows (auto 45/55, USD x conv, received-date auto)"],
        ["updateAllocationCell / recomputeAllocation", "Template 2 overrides"],
        ["setAllotment / setSetting", "Manual budget / emergency cap & opening balance"],
        ["getMonthNotes / setMonthNote / addMonthAutoLog", "Read notes / save the manual note / append a dedup'd auto-log line"],
        ["exportJSON / importJSON / resetToSeed / wipe", "Backup / restore / clear"],
    ],
)
h(2, "D.4 Work-log columns (Template 1)")
code(
"""Month · Date · Project · Task ID · Task No. · Rate/hr · Hours · USD · Conv. Rate
· INR Received · Partner Share · My Share · Bonus · Received Date · Status""")

spacer()
p("End of document. Generated by docs/build_docs.py on 2026-06-14.", style="Standard")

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
  <dc:date>2026-06-14T00:00:00</dc:date>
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
