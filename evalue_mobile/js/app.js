/*
 * app.js — UI controller for the Evalue mobile PWA.
 * Reads/writes through EvalueStore (localStorage); charts via local Chart.js.
 * Fully offline. Now also handles the freelancing / earnings module.
 */
"use strict";

const CATS = ["Food", "Travel", "Extra"];
const COLORS = { Food: "#f6b73c", Travel: "#4aa8ff", Extra: "#b07cff" };
const charts = {};
const num = EvalueStore.num;

// live "today" — read fresh from the device, so it updates by itself each day
const TODAY = EvalueStore.today();              // DD/MM/YYYY
const CUR_MONTH = EvalueStore.monthOf(TODAY);   // MM/YYYY

let DATA = { data_by_date: {}, monthly_allotment: {}, saved_section: {}, earnings: { projects: [], nextId: 1 }, settings: { emergencyCap: 50000, emergencyStart: 0 } };
let selectedCat = "Food";
let currentProjectId = null;
let selectedMonth = null;   // "MM/YYYY" when a completed month is picked in Monthly mode
let _rescueAck = "";        // de-dupes the emergency-rescue popup (one pop per distinct breach)

// compute() with income sources: the store handle lets the engine resolve
// recurring income landings. Alias keeps call sites short.
const computeWith = (data, settings, month) =>
  EvalueFinance.compute(data, settings, month, EvalueStore);

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const fmt = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
const fmt2 = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parseDMY = (s) => { const [d, m, y] = s.split("/").map(Number); return new Date(y, m - 1, d); };
const monthKey = (s) => EvalueStore.monthOf(s);
const monthLabel = (mk) => { const [m, y] = mk.split("/"); return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "short", year: "2-digit" }); };
const monthLabelLong = (mk) => { const [m, y] = mk.split("/"); return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" }); };
const weekday = (dmy) => { const [d, m, y] = dmy.split("/").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-IN", { weekday: "short" }); };
const sortDates = (a) => a.sort((x, y) => parseDMY(x) - parseDMY(y));
const sortMonths = (a) => a.sort((x, y) => { const [mx, yx] = x.split("/").map(Number), [my, yy] = y.split("/").map(Number); return yx - yy || mx - my; });
const amtOf = (e) => (typeof e === "number" ? e : num(e && e.amount));
const noteOf = (e) => (e && typeof e === "object" ? (e.note || "") : "");
const catTotal = (date, cat) => (DATA.data_by_date[date]?.[cat] || []).reduce((s, e) => s + amtOf(e), 0);
const dayTotal = (date) => CATS.reduce((s, c) => s + catTotal(date, c), 0);
const escapeHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- native-APK bridges ----------
// Inside the APK, window.EvalueNative (MainActivity.java) exists. Blob
// downloads don't work in a file:// WebView, so exports go through the native
// "save to Downloads" bridge instead; toasts route to native toasts too.
const native = window.EvalueNative || null;
function isNativeApp() { return !!native && typeof native.saveText === "function"; }

// Save text content as a file: native Downloads folder in the APK, blob
// download in the browser. Returns a description of where it went.
function saveTextFile(name, mime, text) {
  if (isNativeApp()) {
    const res = native.saveText(name, mime, text);
    if (typeof res === "string" && res.startsWith("ERR:")) throw new Error(res.slice(4));
    return res.startsWith("downloads://") ? "Downloads" : res;
  }
  const blob = new Blob([text], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  URL.revokeObjectURL(a.href);  return "download";
}

// ---------- monthly snapshot mode ----------
// In "Monthly" mode the dashboard reflects a single COMPLETED month exactly as
// it stood on its final day (11:59pm). viewMonth() is that month, else the live
// current month — so everything outside this mode behaves exactly as before.
function monthlyActive() { return $("rangeSel").value === "monthly" && !!selectedMonth; }
function viewMonth() { return monthlyActive() ? selectedMonth : CUR_MONTH; }

// A copy of the data trimmed to everything on/before the last instant of month
// `mk` — for a true end-of-month snapshot, later expenses and payments received
// in a later month must not count.
function dataUpTo(mk) {
  const full = EvalueStore.getData();
  if (!mk) return full;
  const [m, y] = mk.split("/").map(Number);
  const end = new Date(y, m, 0, 23, 59, 59, 999).getTime();   // last instant of month mk
  const out = Object.assign({}, full);
  out.data_by_date = {};
  for (const d of Object.keys(full.data_by_date))
    if (parseDMY(d).getTime() <= end) out.data_by_date[d] = full.data_by_date[d];
  const e = full.earnings || { projects: [], nextId: 1 };
  out.earnings = {
    nextId: e.nextId,
    projects: (e.projects || []).map((p) => Object.assign({}, p, {
      log: (p.log || []).filter((r) => {
        if (r.status !== "Received") return true;             // non-received never funds a month
        const rm = monthKey(r.receivedDate || r.date);
        return rm && EvalueFinance.cmpMonth(rm, mk) <= 0;      // received on/before this month
      }),
    })),
  };
  // a snapshot only sees the fund moves dated on/before it ends
  out.transfers = (full.transfers || []).filter((t) => {
    const tm = monthKey(t && t.date);
    return tm && EvalueFinance.cmpMonth(tm, mk) <= 0;
  });
  return out;
}
function viewData() { return monthlyActive() ? dataUpTo(selectedMonth) : EvalueStore.getData(); }
function finForView() { return computeWith(viewData(), EvalueStore.getSettings(), viewMonth()); }

// ---------- date range (anchored to the REAL current month) ----------
function activeDates() {
  let dates = sortDates(Object.keys(DATA.data_by_date));
  const sel = $("rangeSel").value;
  if (sel === "monthly") return selectedMonth ? dates.filter((d) => monthKey(d) === selectedMonth) : dates;
  if (sel === "all" || !dates.length) return dates;
  if (sel === "1") return dates.filter((d) => monthKey(d) === CUR_MONTH);
  const [cm, cy] = CUR_MONTH.split("/").map(Number);
  const cutoff = new Date(cy, cm - 1 - 2, 1); // first day of the month two before this one
  return dates.filter((d) => parseDMY(d) >= cutoff);
}

function monthlySpend(dbd) {
  dbd = dbd || DATA.data_by_date;
  const out = {};
  for (const d of Object.keys(dbd)) {
    const mk = monthKey(d);
    out[mk] = out[mk] || { Food: 0, Travel: 0, Extra: 0 };
    for (const c of CATS) out[mk][c] += (dbd[d]?.[c] || []).reduce((s, e) => s + amtOf(e), 0);
  }
  return out;
}

// ---------- toast ----------
function toastPage(msg, ok = true) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show " + (ok ? "ok" : "err");
  setTimeout(() => (t.className = "toast"), 2500);
}
// Every toast routes here: native toast inside the APK, in-page toast in a browser.
function toast(msg, ok = true) {
  if (isNativeApp()) { native.toast((ok ? "" : "⚠ ") + msg); return; }
  toastPage(msg, ok);
}

// ---------- KPIs ----------
// months covered by the current range selector (null = all)
function rangeMonthKeys() {
  const sel = $("rangeSel").value;
  if (sel === "monthly") return selectedMonth ? [selectedMonth] : null;
  if (sel === "1") return [CUR_MONTH];
  if (sel === "3") return [EvalueFinance.prevMonth(EvalueFinance.prevMonth(CUR_MONTH)), EvalueFinance.prevMonth(CUR_MONTH), CUR_MONTH];
  return null; // all time
}

function renderKpis(dates) {
  const grand = { Food: 0, Travel: 0, Extra: 0 };
  let total = 0;
  for (const d of dates) for (const c of CATS) { const v = catTotal(d, c); grand[c] += v; total += v; }
  const avgDay = dates.length ? total / dates.length : 0;
  const topCat = CATS.reduce((a, b) => (grand[a] >= grand[b] ? a : b), "Food");

  // NET POSITION = money available to spend (budget + buffer) MINUS what's spent.
  // Spend 0 -> you keep all of it; every rupee spent deducts from the saved figure.
  const fin = finForView();
  const rm = rangeMonthKeys();
  let available = 0;
  for (const m of fin.perMonth) if (rm === null || rm.includes(m.month)) available += m.budgetPool + m.bufferPool;
  const net = available - total;

  const cards = [
    { label: "Total spent", value: fmt(total), sub: dates.length + (dates.length === 1 ? " day" : " days") },
    { label: "Avg / day", value: fmt(avgDay), sub: total ? "Top: " + topCat : "—" },
    { label: "Net saved", value: fmt(net), sub: `of ${fmt(available)} available`, cls: net >= 0 ? "pos" : "neg" },
    { label: "Invested", value: fmt(fin.investTotal), sub: "invest pot · movable", cls: "pos" },
  ];
  $("kpis").innerHTML = cards.map((c) => `
    <div class="kpi"><div class="label">${c.label}</div>
      <div class="value ${c.cls || ""}">${c.value}</div><div class="sub">${c.sub}</div></div>`).join("");
}

// ---------- earnings summary (dashboard) ----------
function earningsSummary(projects, month) {
  projects = projects || EvalueStore.listProjects();
  month = month || CUR_MONTH;
  let received = 0, pending = 0, processing = 0, monthReceived = 0;
  for (const pr of projects) for (const r of pr.log) {
    const ab = num(r.myShare) + num(r.bonus);
    if (r.status === "Received") {
      received += ab;
      if (monthKey(r.receivedDate || r.date) === month) monthReceived += ab;  // by RECEIVED date
    } else if (r.status === "Under Processing") processing += ab;
    else pending += ab;
  }
  return { count: projects.length, received, pending, processing, monthReceived };
}
function renderEarnings() {
  const s = earningsSummary(viewData().earnings.projects, viewMonth());
  const card = $("earnCard");
  if (!s.count) { card.hidden = true; return; }
  card.hidden = false;
  const cards = [
    { label: "Received", value: fmt(s.received), sub: `${s.count} project${s.count > 1 ? "s" : ""}`, cls: "pos" },
    { label: "Pending", value: fmt(s.pending), sub: "awaiting payment", cls: s.pending > 0 ? "neg" : "" },
    { label: "Processing", value: fmt(s.processing), sub: "under processing", cls: s.processing > 0 ? "warn" : "" },
    { label: "Received this month", value: fmt(s.monthReceived), sub: monthLabel(viewMonth()) },
  ];
  $("earnKpis").innerHTML = cards.map((c) => `
    <div class="mini-kpi"><div class="label">${c.label}</div>
      <div class="value ${c.cls || ""}">${c.value}</div><div class="sub">${c.sub}</div></div>`).join("");
}

// ---------- overspend-cascade narration (shared by the pools card + the popup) ----------
// Turns a month's computed pools into the ordered "how the overspend was covered"
// steps: carried-debt clear → buffer → cross-category help → emergency → insurance
// → still-uncovered. Used both inline on the dashboard and inside the alert modal.
function cascadeLines(cur) {
  const L = [];
  if (cur.carryIn > 0) {
    const cleared = cur.carryPaidByBudget + cur.carryPaidByBuffer + cur.carryPaidByEmergency;
    const parts = [];
    if (cur.carryPaidByBudget > 0) parts.push(`${fmt(cur.carryPaidByBudget)} from budget`);
    if (cur.carryPaidByBuffer > 0) parts.push(`${fmt(cur.carryPaidByBuffer)} from buffer`);
    if (cur.carryPaidByEmergency > 0) parts.push(`${fmt(cur.carryPaidByEmergency)} from emergency`);
    L.push({ t: `Cleared <b>${fmt(cleared)}</b> debt carried from last month — ${parts.join(", ")}` });
  }
  if (cur.bufferUsed > 0)
    L.push({ t: `Buffer absorbed <b>${fmt(cur.bufferUsed)}</b> <span class="muted">of ${fmt(cur.bufferPool)}</span>` });
  if (cur.crossUsed > 0) {
    const givers = CATS.filter((c) => cur.crossFrom[c] > 0).map((c) => `${c} ${fmt(cur.crossFrom[c])}`).join(" · ");
    L.push({ t: `Other categories chipped in <b>${fmt(cur.crossUsed)}</b> — ${givers}` });
  }
  if (cur.emerRescue > 0)
    L.push({ t: `Emergency fund rescued <b>${fmt(cur.emerRescue)}</b> to zero the categories`, cls: "warn" });
  if (cur.insurance > 0)
    L.push({ t: `Reserved <b>${fmt(cur.insurance)}</b> survival money (${fmt(cur.insurancePerCat)}/category) from emergency`, cls: "warn" });
  if (cur.uncovered > 0)
    L.push({ t: `Emergency exhausted — <b>${fmt(cur.uncovered)}</b> left uncovered (${fmt(cur.uncovered / CATS.length)}/category) → carried to next month`, cls: "bad" });
  return L;
}

// ---------- budget & pools (earnings-driven) ----------
function renderPools() {
  const card = $("poolsCard");
  const fin = finForView();
  const cur = fin.current;
  const anySpend = (m) => m && (m.spend.Food || m.spend.Travel || m.spend.Extra);
  const hasActivity = fin.perMonth.some((m) => m.fund > 0 || m.budgetPool > 0 || anySpend(m)) ||
    fin.emergency > 0 || fin.investTotal > 0 || fin.taxTotal > 0;
  if (!hasActivity || !cur) { card.hidden = true; return; }
  card.hidden = false;
  $("poolsMonth").textContent = monthLabel(viewMonth());

  // who overspent (named in each helper's "gave … to cover" line)
  const overNames = CATS.filter((c) => cur.over[c] > 0).join(" & ") || "overspend";
  const resetMode = cur.insurance > 0;            // emergency tapped + survival allotted -> caps reset to ₹500
  const debtMode = cur.uncovered > 0;             // emergency drained -> shortfall split evenly & carried
  const perCatDebt = debtMode ? cur.uncovered / CATS.length : 0;

  const catRows = CATS.map((c) => {
    const head = (amt) => `<div class="pool-head"><span class="pill ${c}">${c}</span><span class="pool-amt">${amt}</span></div>`;

    // ---- Mode C: emergency drained, leftover shortfall split evenly across the categories ----
    if (debtMode) {
      const cap = cur.caps[c], spent = cur.spend[c];
      return `<div class="pool-row">
        ${head(`<span style="color:var(--bad)">−${fmt(perCatDebt)}</span>`)}
        <div class="pbar"><div class="pseg" style="width:100%;background:var(--bad)"></div></div>
        <div class="pool-sub">spent ${fmt(spent)} <span class="muted">/ ${fmt(cap)} cap</span> · <span style="color:var(--bad)">−${fmt(perCatDebt)} carried to next month</span></div></div>`;
    }

    // ---- Mode B: caps + buffer exhausted; every category restarts on its ₹500 survival money ----
    if (resetMode) {
      const surv = cur.insurancePerCat;
      return `<div class="pool-row">
        ${head(`${fmt(0)} <span class="muted">/ ${fmt(surv)}</span>`)}
        <div class="pbar"><div class="pseg" style="width:0%;background:${COLORS[c]}"></div></div>
        <div class="pool-sub">${fmt(surv)} survival left · unspent returns to emergency</div></div>`;
    }

    // ---- Mode A: normal — spent (own colour) + given-away (green) + blank (free for later) ----
    const cap = cur.caps[c], spent = cur.spend[c], over = cur.over[c], gave = cur.crossFrom[c];
    const spentPct = cap > 0 ? Math.min(100, (spent / cap) * 100) : (spent > 0 ? 100 : 0);
    const gavePct = cap > 0 ? Math.max(0, Math.min(100 - spentPct, (gave / cap) * 100)) : 0;
    const bars = `<div class="pseg" style="width:${spentPct}%;background:${COLORS[c]}"></div>` +
                 (gave > 0 ? `<div class="pseg" style="width:${gavePct}%;background:var(--good)"></div>` : "");
    let amt, sub;
    if (over > 0) {
      amt = `${fmt(spent)} <span class="muted">/ ${fmt(cap)}</span>`;
      sub = `spent ${fmt(spent)} · <span style="color:var(--bad)">over ${fmt(over)}</span> — auto-covered · ₹0 left`;
    } else if (gave > 0) {
      amt = `${fmt(spent + gave)} <span class="muted">/ ${fmt(cap)}</span>`;
      sub = `<span style="color:var(--good)">gave ${fmt(gave)}</span> to cover overspend - ${overNames} · ${fmt(cur.surplus[c] - gave)} left`;
    } else {
      amt = `${fmt(spent)} <span class="muted">/ ${fmt(cap)}</span>`;
      sub = `${fmt(cur.remainingCap[c])} left of ${fmt(cap)}`;
    }
    return `<div class="pool-row">${head(amt)}<div class="pbar">${bars}</div><div class="pool-sub">${sub}</div></div>`;
  }).join("");

  const note = cur.fund <= 0
    ? `<div class="pool-note">No budget yet this month — it fills from payments <b>received this month</b> (₹0 so far). Mark a task “Received” with a received date in this month.</div>`
    : "";

  // the cascade panel only appears when a breach happened (or old debt was cleared)
  const lines = cascadeLines(cur);
  let cascade = "";
  if (cur.rescueTriggered || cur.carryIn > 0) {
    const head = cur.rescueTriggered
      ? `⚠️ Over budget — auto-rebalanced`
      : `Cleared carried debt`;
    cascade = `<div class="cascade"><div class="cascade-title">${head}</div>` +
      lines.map((l) => `<div class="cascade-step ${l.cls || ""}">${l.t}</div>`).join("") + `</div>`;
  }

  const summary = [
    { label: "Buffer left", value: fmt(cur.bufferRemaining), sub: `of ${fmt(cur.bufferPool)}` },
    { label: "Emergency", value: fmt(fin.emergency), sub: `cap ${fmt(fin.emergencyCap)}` },
    { label: "Investment", value: fmt(fin.investTotal), sub: "pool · movable" },
    { label: "Tax reserve", value: fmt(fin.taxTotal), sub: "30% · movable" },
  ];
  if (cur.transferIn > 0) summary.push({ label: "Moved in", value: fmt(cur.transferIn), sub: "from Tax/Invest/Emergency" });
  if (cur.transferOut > 0) summary.push({ label: "Moved out", value: fmt(cur.transferOut), sub: "into budget / other pools" });
  if (cur.carryOut > 0) summary.push({ label: "Carried debt", value: fmt(cur.carryOut), sub: "owed to next month", cls: "neg" });
  const minis = `<div class="mini-kpis" style="margin-top:12px;">` + summary.map((c) =>
    `<div class="mini-kpi"><div class="label">${c.label}</div><div class="value ${c.cls || ""}">${c.value}</div><div class="sub">${c.sub}</div></div>`).join("") + `</div>`;

  $("poolsBody").innerHTML = note + catRows + cascade + minis;
}

// ---------- emergency-rescue popup (live month only, one pop per distinct breach) ----------
function maybeShowRescue(fin) {
  if (monthlyActive()) return;                  // snapshots never pop — only the live month
  const cur = fin.current;
  if (!cur || !(cur.emerRescue > 0 || cur.insurance > 0)) return;  // only when EMERGENCY is tapped
  const key = `${cur.month}|${cur.emerRescue}|${cur.insurance}|${cur.uncovered}`;
  if (_rescueAck === key) return;               // already shown for this exact state
  _rescueAck = key;
  const body = `<p>Spending blew past every category cap <b>and</b> the buffer for <b>${monthLabelLong(cur.month)}</b>, so the emergency fund stepped in:</p>` +
    `<div class="cascade in-modal">` +
    cascadeLines(cur).map((l) => `<div class="cascade-step ${l.cls || ""}">${l.t}</div>`).join("") + `</div>` +
    (cur.insurance > 0
      ? `<p>Every category now has <b>${fmt(cur.insurancePerCat)}</b> to last the rest of the month; anything unspent flows back to the emergency fund.</p>`
      : cur.uncovered > 0
        ? `<p>The emergency fund is exhausted — <b>${fmt(cur.uncovered)}</b> (${fmt(cur.uncovered / CATS.length)} per category) is carried to next month and cleared by its earnings, then buffer, then emergency.</p>`
        : "");
  $("rescueAlertBody").innerHTML = body;
  $("rescueAlert").hidden = false;
}

// ---------- auto-log: stamp a dated line into the month's notes when its rebalance state changes ----------
function logMonthEvents() {
  if (monthlyActive()) return;                  // only the live current month auto-logs
  const fin = computeWith(EvalueStore.getData(), EvalueStore.getSettings(), CUR_MONTH);
  const cur = fin.current;
  if (!cur || !(cur.rescueTriggered || cur.carryIn > 0)) return;   // nothing noteworthy this month
  const sig = [cur.bufferUsed, cur.crossUsed, cur.emerRescue, cur.insurance, cur.uncovered, cur.carryIn].join("|");
  const text = cascadeLines(cur).map((l) => l.t.replace(/<[^>]+>/g, "")).join("; ");
  if (text) EvalueStore.addMonthAutoLog(cur.month, sig, text);
}

// ---------- charts ----------
Chart.defaults.color = "#8a96b3";
Chart.defaults.borderColor = "#263150";
Chart.defaults.font.family = "Inter, system-ui, sans-serif";
const gridOpt = { grid: { color: "rgba(38,49,80,.5)" } };
function mount(id, cfg) { if (charts[id]) charts[id].destroy(); charts[id] = new Chart($(id), cfg); }
const baseOpts = { responsive: true, maintainAspectRatio: false };

function renderDaily(dates) {
  const labels = dates.map((d) => parseDMY(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }));
  const bars = CATS.map((c) => ({ type: "bar", label: c, data: dates.map((d) => catTotal(d, c)), backgroundColor: COLORS[c], stack: "s", borderRadius: 2 }));
  const line = { type: "line", label: "Total", data: dates.map(dayTotal), borderColor: "#e7ecf7", tension: .35, pointRadius: 0, borderWidth: 1.6, fill: false };
  mount("dailyChart", { data: { labels, datasets: [...bars, line] }, options: { ...baseOpts, interaction: { mode: "index", intersect: false },
    plugins: { legend: { position: "top", labels: { boxWidth: 12, font: { size: 10 } } }, tooltip: { callbacks: { label: (c) => c.dataset.label + ": " + fmt(c.parsed.y) } } },
    scales: { x: { stacked: true, ...gridOpt, ticks: { maxTicksLimit: 7, font: { size: 9 } } }, y: { stacked: true, ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } } });
}
function renderCumulative(dates) {
  let run = 0; const data = dates.map((d) => (run += dayTotal(d)));
  const labels = dates.map((d) => parseDMY(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }));
  mount("cumChart", { type: "line", data: { labels, datasets: [{ label: "Cumulative", data, borderColor: "#6ea8ff", backgroundColor: "rgba(110,168,255,.18)", fill: true, tension: .3, pointRadius: 0, borderWidth: 2 }] },
    options: { ...baseOpts, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmt(c.parsed.y) } } },
      scales: { x: { ...gridOpt, ticks: { maxTicksLimit: 6, font: { size: 9 } } }, y: { ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } } });
}
function renderDoughnut(dates) {
  const totals = CATS.map((c) => dates.reduce((a, d) => a + catTotal(d, c), 0));
  mount("doughnut", { type: "doughnut", data: { labels: CATS, datasets: [{ data: totals, backgroundColor: CATS.map((c) => COLORS[c]), borderColor: "#141a2e", borderWidth: 3 }] },
    options: { ...baseOpts, cutout: "60%", plugins: { legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => c.label + ": " + fmt(c.parsed) } } } } });
}
function renderSavings() {
  const fin = finForView();
  const rows = fin.perMonth.filter((m) => (m.budgetPool + m.bufferPool) > 0 || m.spend.Food || m.spend.Travel || m.spend.Extra);
  const months = rows.map((m) => m.month);
  const vals = rows.map((m) => (m.budgetPool + m.bufferPool) - (m.spend.Food + m.spend.Travel + m.spend.Extra));
  mount("savingsChart", { type: "bar", data: { labels: months.map(monthLabel), datasets: [{ data: vals, backgroundColor: vals.map((v) => (v >= 0 ? "rgba(52,211,153,.85)" : "rgba(251,113,133,.85)")), borderRadius: 5 }] },
    options: { ...baseOpts, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmt(c.parsed.y) } } },
      scales: { x: { ...gridOpt, ticks: { font: { size: 9 } } }, y: { ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } } });
}
function renderBudget() {
  const fin = finForView();
  const rows = fin.perMonth.filter((m) => m.budgetPool > 0 || m.spend.Food || m.spend.Travel || m.spend.Extra);
  const months = rows.map((m) => m.month);
  const budget = rows.map((m) => m.budgetPool);
  const actual = rows.map((m) => m.spend.Food + m.spend.Travel + m.spend.Extra);
  mount("budgetChart", { type: "bar", data: { labels: months.map(monthLabel), datasets: [
      { label: "Budget", data: budget, backgroundColor: "rgba(110,168,255,.55)", borderRadius: 4 },
      { label: "Actual", data: actual, backgroundColor: "rgba(176,124,255,.85)", borderRadius: 4 } ] },
    options: { ...baseOpts, plugins: { legend: { position: "top", labels: { boxWidth: 12, font: { size: 10 } } }, tooltip: { callbacks: { label: (c) => c.dataset.label + ": " + fmt(c.parsed.y) } } },
      scales: { x: { ...gridOpt, ticks: { font: { size: 9 } } }, y: { ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } } });
}
function renderStack() {
  const spend = monthlySpend(viewData().data_by_date);
  const months = sortMonths(Object.keys(spend));
  mount("stackChart", { type: "bar", data: { labels: months.map(monthLabel), datasets: CATS.map((c) => ({ label: c, data: months.map((m) => spend[m][c]), backgroundColor: COLORS[c], stack: "s", borderRadius: 2 })) },
    options: { ...baseOpts, plugins: { legend: { position: "top", labels: { boxWidth: 12, font: { size: 10 } } }, tooltip: { callbacks: { label: (c) => c.dataset.label + ": " + fmt(c.parsed.y) } } },
      scales: { x: { stacked: true, ...gridOpt, ticks: { font: { size: 9 } } }, y: { stacked: true, ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } } });
}

// ---------- recent expense list ----------
// ---------- expense day list + day detail ----------
let currentDay = null;
const longDate = (d) => `${weekday(d)}, ${parseDMY(d).toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}`;
const dayTotalAll = (date) => CATS.reduce((s, c) => s + (DATA.data_by_date[date]?.[c] || []).reduce((a, e) => a + amtOf(e), 0), 0);
const dayCount = (date) => CATS.reduce((s, c) => s + (DATA.data_by_date[date]?.[c] || []).length, 0);

// expense day list — sort + month filter (mirrors the Earned section's controls)
let expSortKey = "date", expSortDir = "desc", expMonthFilter = "all";

function populateExpMonthFilter() {
  const months = [...new Set(Object.keys(DATA.data_by_date).map(monthKey).filter(Boolean))];
  if (!months.includes(CUR_MONTH)) months.push(CUR_MONTH);
  months.sort((a, b) => EvalueFinance.cmpMonth(b, a));     // newest first
  if (expMonthFilter !== "all" && !months.includes(expMonthFilter)) expMonthFilter = "all";
  $("expMonthFilter").innerHTML = `<option value="all">All months</option>` +
    months.map((m) => `<option value="${m}" ${m === expMonthFilter ? "selected" : ""}>${monthLabelLong(m)}</option>`).join("");
}

function renderDayList() {
  DATA = EvalueStore.getData();
  populateExpMonthFilter();
  let days = Object.keys(DATA.data_by_date);
  const showToday = expMonthFilter === "all" || expMonthFilter === CUR_MONTH;
  if (showToday && !days.includes(TODAY)) days.push(TODAY);   // keep today available to log against
  if (expMonthFilter !== "all") days = days.filter((d) => monthKey(d) === expMonthFilter);
  const dir = expSortDir === "asc" ? 1 : -1;
  days.sort((a, b) => dir * (expSortKey === "amount" ? (dayTotalAll(a) - dayTotalAll(b)) : (parseDMY(a) - parseDMY(b))));
  if (!days.length) {
    $("dayList").innerHTML = `<div class="empty-proj">No expenses${expMonthFilter !== "all" ? " in " + monthLabelLong(expMonthFilter) : " yet"}.</div>`;
    return;
  }
  $("dayList").innerHTML = days.map((d) => {
    const total = dayTotalAll(d), n = dayCount(d), isToday = d === TODAY;
    return `<div class="proj-item day-item" data-day="${d}">
      <div><div class="pname">${longDate(d)}${isToday ? ' <span class="today-chip">today</span>' : ""}</div>
        <div class="pmeta">${n} ${n === 1 ? "entry" : "entries"}</div></div>
      <div style="display:flex;align-items:center;">
        <div class="pval"><div class="big">${fmt(total)}</div><div class="pmeta">spent</div></div>
        <span class="chev">›</span>
      </div></div>`;
  }).join("");
}

function openDay(date) {
  currentDay = date;
  $("dayTitle").textContent = longDate(date);
  renderDayEntries();
  switchView("expday", "expenses");
}

function renderDayEntries() {
  DATA = EvalueStore.getData();
  const rows = [];
  for (const cat of CATS) (DATA.data_by_date[currentDay]?.[cat] || []).forEach((e, index) => rows.push({ cat, amt: amtOf(e), note: noteOf(e), index }));
  const el = $("dayEntries");
  if (!rows.length) { el.innerHTML = `<div class="empty">No expenses on this day yet — add one above.</div>`; return; }
  el.innerHTML = rows.map((r) => `
    <div class="entry">
      <div class="left">
        <span class="date"><span class="pill ${r.cat}">${r.cat}</span></span>
        ${r.note ? `<span class="enote">${escapeHtml(r.note)}</span>` : ""}
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="amt">${fmt(r.amt)}</span>
        <button class="del" data-cat="${r.cat}" data-index="${r.index}">delete</button>
      </div></div>`).join("");
}

// ---------- income sources (Income tab) ----------
const FREQ_LABEL = { monthly: "monthly", fortnightly: "fortnightly", weekly: "weekly", custom_days: "day cycle", once: "one-time" };
let editingIncomeId = 0;   // 0 = creating

function incomeScheduleText(s) {
  const f = s.freq || {};
  if (f.kind === "monthly") return `monthly · day ${f.on}${(f.every | 0) > 1 ? ` · every ${f.every} months` : ""}`;
  if (f.kind === "weekly") return `weekly · ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][f.weekday | 0]}${(f.every | 0) > 1 ? ` · every ${f.every} weeks` : ""}`;
  if (f.kind === "fortnightly") return `fortnightly · from ${f.anchor || s.created}`;
  if (f.kind === "custom_days") return `every ${f.every || 1} days · from ${f.anchor || s.created}`;
  if (f.kind === "once") return `one-time · ${f.on || s.created}`;
  return f.kind || "?";
}

function renderIncomes() {
  const el = $("incomeList");
  const list = EvalueStore.listIncomes();
  if (!list.length) {
    el.innerHTML = `<div class="empty-proj">No income sources yet — tap “+ Add” to add your stipend, salary, anything recurring.</div>`;
    return;
  }
  el.innerHTML = list.map((s) => {
    const next = EvalueStore.nextIncomeOn(s, TODAY);
    const nextTxt = s.active === false
      ? `<span style="color:var(--muted)">paused</span>`
      : next ? `next credit <b>${next.date}</b>` : `no upcoming credit`;
    return `<div class="proj-item income-item" data-id="${s.id}">
      <div>
        <div class="pname">${escapeHtml(s.name)}${s.active === false ? ' <span class="paused-chip">paused</span>' : ""}</div>
        <div class="pmeta">${incomeScheduleText(s)} · <span class="income-next">${nextTxt}</span></div>
        ${s.note ? `<div class="pmeta">${escapeHtml(s.note)}</div>` : ""}
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <div class="pval"><div class="big" style="color:var(--good)">${fmt(s.amount)}</div><div class="ptag" style="color:var(--muted)">${FREQ_LABEL[s.freq.kind] || s.freq.kind}</div></div>
        <button class="icon-btn" data-income-act="edit" title="Edit">✏️</button>
        <button class="icon-btn ${s.active === false ? "" : "danger"}" data-income-act="toggle" title="${s.active === false ? "Resume" : "Pause"}">${s.active === false ? "▶" : "⏸"}</button>
      </div></div>`;
  }).join("");
}

function showIncomeForm(src) {
  editingIncomeId = src ? src.id : 0;
  $("incomeForm").hidden = false;
  $("inName").value = src ? src.name : "";
  $("inAmt").value = src ? src.amount : "";
  $("inFreq").value = src ? src.freq.kind : "monthly";
  $("inEvery").value = src && src.freq.every ? src.freq.every : 1;
  $("inOn").value = src && src.freq.on ? src.freq.on : 1;
  $("inWeekday").value = src ? String(src.freq.weekday | 0) : "1";
  $("inAnchor").value = src && src.freq.anchor ? src.freq.anchor : "";
  $("inNote").value = src ? src.note : "";
  $("inSaveBtn").textContent = src ? "Save changes" : "Add source";
  syncIncomeFormFields();
  $("incomeForm").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// show only the fields the chosen frequency actually uses
function syncIncomeFormFields() {
  const kind = $("inFreq").value;
  const show = (id, on) => { $(id).hidden = !on; };
  show("inEveryWrap", kind === "monthly" || kind === "weekly" || kind === "custom_days");
  show("inOnWrap", kind === "monthly");
  show("inWeekdayWrap", kind === "weekly");
  show("inAnchorWrap", kind === "fortnightly" || kind === "custom_days");
}

function hideIncomeForm() { $("incomeForm").hidden = true; editingIncomeId = 0; }

// ---------- budget panel (auto box + manual override) ----------
function renderBudgetPanel() {
  DATA = EvalueStore.getData();
  $("budgetBoxMonth").textContent = monthLabel(CUR_MONTH);
  const fin = computeWith(DATA, EvalueStore.getSettings(), CUR_MONTH);
  const cur = fin.current;
  const manual = !!(cur && cur.manual);
  const total = cur ? cur.budgetPool : 0;
  const incomeNow = (cur && cur.income ? cur.income : []);
  const incomeLine = incomeNow.length
    ? `<div class="pool-note">💰 Funded by: ${incomeNow.map((e) => `<b>${escapeHtml(e.name)}</b> ${fmt(e.amount)} (${e.date})`).join(" · ")}${incomeNow.length > 1 ? " — total " + fmt(incomeNow.reduce((s, e) => s + e.amount, 0)) : ""}</div>`
    : "";
  const head = `<div class="budget-total">${fmt(total)} <span class="muted">total · ${manual ? "manual override" : incomeNow.length ? "from income" : "auto"}</span></div>`;
  const note = (cur && cur.fund <= 0 && !manual)
    ? `<div class="pool-note">₹0 so far — this month fills from payments <b>received this month</b>. Mark a task “Received” with a received date in ${monthLabel(CUR_MONTH)} (in Earned).</div>` : "";
  const rows = CATS.map((c) => {
    const cap = cur ? cur.caps[c] : 0, spent = cur ? cur.spend[c] : 0;
    const rem = Math.max(0, cap - spent), over = Math.max(0, spent - cap);
    const pct = cap > 0 ? Math.min(100, (spent / cap) * 100) : (spent > 0 ? 100 : 0);
    const color = over > 0 ? "var(--bad)" : COLORS[c];
    const sub = spent > 0 ? `spent ${fmt(spent)} · ${over > 0 ? "over " + fmt(over) : fmt(rem) + " left"}` : `${fmt(cap)} available`;
    return `<div class="pool-row">
      <div class="pool-head"><span class="pill ${c}">${c}</span><span class="pool-amt">${fmt(cap)} <span class="muted">cap</span></span></div>
      <div class="pbar"><div class="pfill" style="width:${pct}%;background:${color}"></div></div>
      <div class="pool-sub">${sub}</div></div>`;
  }).join("");
  $("budgetBox").innerHTML = head + incomeLine + note + rows;
  // prefill manual form for the current month
  $("budMonth").value = CUR_MONTH;
  const man = DATA.monthly_allotment[CUR_MONTH];
  $("budFood").value = man && man.Food ? man.Food : "";
  $("budTravel").value = man && man.Travel ? man.Travel : "";
  $("budExtra").value = man && man.Extra ? man.Extra : "";

  // month notes (manual + auto-log), newest log entry first
  $("noteMonth").textContent = monthLabel(CUR_MONTH);
  const notes = EvalueStore.getMonthNotes(CUR_MONTH);
  $("monthNote").value = notes.manual || "";
  $("monthAutoLog").innerHTML = (notes.auto && notes.auto.length)
    ? `<div class="autolog-title">Auto log — budget rebalances</div>` +
      notes.auto.slice().reverse().map((e) =>
        `<div class="autolog-row"><span class="autolog-date">${escapeHtml(e.date)}</span>${escapeHtml(e.text)}</div>`).join("")
    : `<div class="autolog-empty">No rebalances logged this month.</div>`;
}

// ---------- pools: manual fund transfers (money out of Tax/Invest/Emergency) ----------
// A transfer moves money OUT of a locked-feeling pool and places it somewhere it
// is usable — this month's budget (so bills get covered), one category, or
// another pool. finance.js applies them chronologically, so the dashboard tally
// reflects the move instead of going negative.
const POOL_LABEL = {
  Tax: "Tax reserve", Invest: "Investment", Emergency: "Emergency fund",
  Budget: "This month's budget", Food: "Food budget", Travel: "Travel budget", Extra: "Extra budget",
};

// applied (balance-clamped) amount per transfer id, across every month
function appliedTransfers(fin) {
  const map = {};
  for (const m of fin.perMonth) for (const t of (m.transfers || [])) map[t.id] = t;
  return map;
}

function populateTransferSelects() {
  const from = $("tfFrom"), to = $("tfTo");
  if (from.options.length) return;
  from.innerHTML = EvalueStore.MOVE_FROM.map((p) => `<option value="${p}">${POOL_LABEL[p]}</option>`).join("");
  to.innerHTML = EvalueStore.MOVE_TO.map((p) => `<option value="${p}">${POOL_LABEL[p]}</option>`).join("");
  to.value = "Budget";
  $("tfDate").value = TODAY;
}

function renderTransfers() {
  DATA = EvalueStore.getData();
  const fin = computeWith(DATA, EvalueStore.getSettings(), CUR_MONTH);
  const cur = fin.current;
  const balances = [
    { label: "Tax reserve", value: fin.taxTotal, sub: "movable" },
    { label: "Investment", value: fin.investTotal, sub: "movable" },
    { label: "Emergency", value: fin.emergency, sub: "cap " + fmt(fin.emergencyCap) },
    { label: "Budget", value: cur ? cur.budgetPool + cur.bufferPool : 0, sub: monthLabel(CUR_MONTH) },
  ];
  $("transferBalances").innerHTML = balances.map((c) => `
    <div class="mini-kpi"><div class="label">${c.label}</div>
      <div class="value">${fmt(c.value)}</div><div class="sub">${c.sub}</div></div>`).join("");

  const applied = appliedTransfers(fin);
  const rows = (DATA.transfers || []).slice().sort((a, b) => parseDMY(b.date) - parseDMY(a.date) || b.id - a.id);
  $("transferList").innerHTML = rows.length
    ? `<div class="autolog-title">Transfers — newest first</div>` + rows.map((t) => {
      const a = applied[t.id];
      const limited = a && a.applied < t.amount;
      const amount = limited ? `${fmt(a.applied)} <span class="muted">of ${fmt(t.amount)}</span>` : fmt(t.amount);
      const dry = a ? "" : ` <span class="muted">(nothing in that pool to move)</span>`;
      return `<div class="autolog-row" style="display:flex;align-items:center;gap:8px;">
        <span style="flex:1;">
          <span class="autolog-date">${escapeHtml(t.date)}</span>
          <b>${POOL_LABEL[t.from] || t.from}</b> → <b>${POOL_LABEL[t.to] || t.to}</b> · ${amount}${dry}${
            t.note ? `<span class="muted"> — ${escapeHtml(t.note)}</span>` : ""}
        </span>
        <button class="del" data-xfer="${t.id}" title="delete this transfer">delete</button>
      </div>`;
    }).join("")
    : `<div class="autolog-empty">No transfers yet — money stays in whatever pool it landed in. Anything in Tax or Investment can be moved here.</div>`;
}

// ---------- data tab: live emergency balance + export area ----------
function renderEmergencyStatus() {
  const st = EvalueStore.getSettings();
  const fin = computeWith(EvalueStore.getData(), st, CUR_MONTH);
  const bal = fin.emergency, cap = fin.emergencyCap;
  const pct = cap > 0 ? Math.min(100, (bal / cap) * 100) : (bal > 0 ? 100 : 0);
  const added = Math.max(0, bal - st.emergencyStart);
  const full = cap > 0 && bal >= cap;
  $("emergencyStatus").innerHTML = `
    <div class="budget-total">${fmt(bal)} <span class="muted">of ${fmt(cap)} cap${full ? " · full ✓" : ""}</span></div>
    <div class="pbar"><div class="pfill" style="width:${pct}%;background:var(--good)"></div></div>
    <div class="pool-sub">opening ${fmt(st.emergencyStart)} + ${fmt(added)} added automatically from earnings</div>`;
}
function renderDataPanel() {
  $("exportArea").value = EvalueStore.exportJSON();
  const st = EvalueStore.getSettings();
  $("setEmerCap").value = st.emergencyCap;
  $("setEmerStart").value = st.emergencyStart;
  renderEmergencyStatus();
}

// ---------- project data export: multi-sheet spreadsheet (2 tabs per month) ----------
const XLS_LOG_H = ["Month", "Date", "Project", "Task ID", "Task No.", "Rate/hr", "Hours", "USD", "Conv Rate", "INR Received", "Partner Share", "My Share", "Bonus", "Received Date", "Status"];
const XLS_LOG_K = ["month", "date", "project", "taskId", "taskNo", "rate", "hours", "usd", "conv", "inr", "partner", "myShare", "bonus", "receivedDate", "status"];
const XLS_EVAL_H = ["Date", "My Share", "After Bonus", "Tax (30%)", "Personal (20%)", "Invest (50%)"];
const XLS_EVAL_K = ["date", "myShare", "afterBonus", "tax", "personal", "invest"];

function exportProjectsExcel() {
  const data = EvalueStore.getData();
  const byMonth = {};
  for (const pr of data.earnings.projects) {
    for (const r of pr.log) { const mk = monthKey(r.date) || "Undated"; (byMonth[mk] = byMonth[mk] || { log: [], ev: [] }).log.push(r); }
    for (const a of pr.allocation) { const mk = monthKey(a.date) || "Undated"; (byMonth[mk] = byMonth[mk] || { log: [], ev: [] }).ev.push(a); }
  }
  const keys = Object.keys(byMonth);
  if (!keys.length) { toast("No project data to export yet", false); return; }
  const ordered = keys.filter((m) => m !== "Undated").sort((a, b) => EvalueFinance.cmpMonth(a, b));
  if (byMonth["Undated"]) ordered.push("Undated");

  const sheets = [];
  for (const mk of ordered) {
    const lbl = mk === "Undated" ? "Undated" : monthLabel(mk);
    sheets.push({ name: lbl + " Log", rows: [XLS_LOG_H].concat(byMonth[mk].log.map((r) => XLS_LOG_K.map((k) => r[k] ?? ""))) });
    sheets.push({ name: lbl + " Eval", rows: [XLS_EVAL_H].concat(byMonth[mk].ev.map((a) => XLS_EVAL_K.map((k) => a[k] ?? ""))) });
  }
  try {
    saveTextFile("Evalue_projects.xls", "application/vnd.ms-excel", EvalueXLSX.build(sheets));
    toast(`Exported ${ordered.length} month${ordered.length > 1 ? "s" : ""} ✓`);
  } catch (err) { toast(err.message, false); }
}

// ---------- monthly snapshot picker (the side dropdown) ----------
// Completed months = months that have activity and have already ended.
function completedMonths() {
  const fin = computeWith(EvalueStore.getData(), EvalueStore.getSettings(), CUR_MONTH);
  const ms = fin.perMonth.map((m) => m.month).filter((m) => EvalueFinance.cmpMonth(m, CUR_MONTH) < 0);
  return [...new Set(ms)].sort((a, b) => EvalueFinance.cmpMonth(b, a)); // newest first
}
function populateMonthSel() {
  const months = completedMonths();
  const sel = $("monthSel");
  if (!months.length) { sel.innerHTML = `<option value="">No ended months yet</option>`; selectedMonth = null; return; }
  if (!selectedMonth || !months.includes(selectedMonth)) selectedMonth = months[0]; // default: most recent
  sel.innerHTML = months.map((m) => `<option value="${m}" ${m === selectedMonth ? "selected" : ""}>${monthLabelLong(m)}</option>`).join("");
}
function onRangeChange() {
  const monthly = $("rangeSel").value === "monthly";
  if (monthly) populateMonthSel(); else selectedMonth = null;
  $("monthSel").hidden = !monthly;
  render();
}

// ---------- master render (dashboard) ----------
function render() {
  DATA = EvalueStore.getData();
  const dates = activeDates();
  $("subhead").textContent = monthlyActive() ? `Snapshot · ${monthLabelLong(viewMonth())}` : `${weekday(TODAY)}, ${TODAY}`;
  renderKpis(dates);
  renderEarnings();
  renderPools();
  maybeShowRescue(finForView());
  logMonthEvents();
  renderDaily(dates);
  renderCumulative(dates);
  renderDoughnut(dates);
  renderSavings();
  renderBudget();
  renderStack();
  $("exportArea").value = EvalueStore.exportJSON();
}

// Each top-level section refreshes itself when navigated to (see switchView).

// project status = rollup of its task statuses (worst-first: not "done" until all Received)
const PROJ_STATUS = {
  "Received": { color: "var(--good)", tag: "Received" },
  "Under Processing": { color: "var(--food)", tag: "Processing" },
  "Pending": { color: "var(--bad)", tag: "Pending" },
  "Empty": { color: "var(--muted)", tag: "no tasks" },
};
function projectStatus(pr) {
  if (!pr.log.length) return "Empty";
  const ss = pr.log.map((r) => r.status || "Pending");
  if (ss.includes("Pending")) return "Pending";
  if (ss.includes("Under Processing")) return "Under Processing";
  return "Received";
}

// sorting + status filter
let projSortKey = "date", projSortDir = "desc", projStatusFilter = "all";
const isDMY = (d) => /^\d{2}\/\d{2}\/\d{4}$/.test(d || "");
const projDates = (pr) => pr.log.map((r) => r.date).filter(isDMY).map((d) => parseDMY(d).getTime());
const projReceivedDates = (pr) => pr.log.filter((r) => r.status === "Received").map((r) => r.receivedDate || r.date).filter(isDMY).map((d) => parseDMY(d).getTime());
function projSortVal(pr) {
  switch (projSortKey) {
    case "duration": { const ds = projDates(pr); return ds.length ? (Math.max(...ds) - Math.min(...ds)) : 0; }
    case "amount": return pr.log.reduce((a, r) => a + num(r.myShare) + num(r.bonus), 0);
    case "month": { const ds = projReceivedDates(pr); return ds.length ? Math.max(...ds) : 0; } // by received month
    case "date": default: { const ds = projDates(pr); return ds.length ? Math.max(...ds) : parseDMY(pr.created).getTime(); }
  }
}

function renderProjects() {
  let list = EvalueStore.listProjects().slice();
  if (projStatusFilter !== "all") list = list.filter((pr) => projectStatus(pr) === projStatusFilter);
  list.sort((a, b) => { const d = projSortVal(a) - projSortVal(b); return projSortDir === "asc" ? d : -d; });
  const el = $("projectList");

  // when sorting by Month, show received funds per month (the month each payment landed in)
  let summary = "";
  if (projSortKey === "month") {
    const fin = computeWith(EvalueStore.getData(), EvalueStore.getSettings(), CUR_MONTH);
    const months = Object.keys(fin.receivedByMonth).sort((a, b) => EvalueFinance.cmpMonth(b, a));
    if (months.length) {
      summary = `<div class="month-summary"><div class="ms-title">Received by month</div>` +
        months.map((m) => `<div class="ms-row"><span>${monthLabel(m)}</span><span class="pos">${fmt(fin.receivedByMonth[m])}</span></div>`).join("") +
        `</div>`;
    }
  }

  if (!list.length) {
    el.innerHTML = summary + `<div class="empty-proj">${projStatusFilter !== "all" ? "No “" + projStatusFilter + "” projects." : "No projects yet — tap “+ New” to create one."}</div>`;
    return;
  }
  el.innerHTML = summary + list.map((pr) => {
    const n = pr.log.length;
    const st = projectStatus(pr), meta = PROJ_STATUS[st];

    // task-status counts, the RECEIVED money, and the OUTSTANDING (not-yet-received) money
    let receivedCount = 0, processingCount = 0, pendingCount = 0, receivedAmount = 0, outstandingAmount = 0;
    for (const r of pr.log) {
      const s = r.status || "Pending";
      const ab = num(r.myShare) + num(r.bonus);
      if (s === "Received") { receivedCount++; receivedAmount += ab; }
      else if (s === "Under Processing") { processingCount++; outstandingAmount += ab; }
      else { pendingCount++; outstandingAmount += ab; }
    }
    // amount shown: the received total once anything's received, else the outstanding total
    const shownAmount = receivedCount > 0 ? receivedAmount : outstandingAmount;

    // "since" = the EARLIEST task date in the log (fallback: project creation date)
    const taskDates = pr.log.map((r) => r.date).filter(isDMY);
    const sinceDate = taskDates.length
      ? taskDates.reduce((min, d) => (parseDMY(d) < parseDMY(min) ? d : min))
      : pr.created;

    // latest received-payment date = MAX over the Received tasks only
    const recvDates = pr.log.filter((r) => r.status === "Received")
      .map((r) => r.receivedDate || r.date).filter(isDMY);
    const maxReceived = recvDates.length
      ? recvDates.reduce((max, d) => (parseDMY(d) > parseDMY(max) ? d : max))
      : null;

    // colour each count: received = green, processing = yellow, pending = red
    const seg = (count, label, color) => `<span style="color:${color}">${count} ${label}</span>`;
    const metaLine = n
      ? `${seg(receivedCount, "received", "var(--good)")} · ${seg(processingCount, "processing", "var(--food)")} · ${seg(pendingCount, "pending", "var(--bad)")} · since ${sinceDate}`
      : `no tasks yet · since ${pr.created}`;

    // right amount = money actually received. Green once anything is in; otherwise
    // ₹0 takes the colour of what's outstanding: pending→red, processing→yellow,
    // a mix of both→orange, and no tasks at all→muted.
    let amtColor;
    if (receivedCount > 0) amtColor = "var(--good)";
    else if (processingCount && pendingCount) amtColor = "var(--orange)";
    else if (processingCount) amtColor = "var(--food)";
    else if (pendingCount) amtColor = "var(--bad)";
    else amtColor = "var(--muted)";

    // right tag: latest received date if anything's in; the mixed bucket reads
    // "Processing + Pending" (matching the orange amount); else the rollup status.
    const mixedOutstanding = !receivedCount && processingCount && pendingCount;
    const tagText = maxReceived ? `${maxReceived} - Received`
      : mixedOutstanding ? "- Processing + Pending"
      : `- ${meta.tag}`;
    const tagColor = maxReceived ? "var(--good)"
      : mixedOutstanding ? "var(--orange)"
      : meta.color;

    return `<div class="proj-item" data-id="${pr.id}">
      <div><div class="pname">${escapeHtml(pr.name)}</div><div class="pmeta">${metaLine}</div></div>
      <div style="display:flex;align-items:center;">
        <div class="pval">
          <div class="big" style="color:${amtColor}">${fmt(shownAmount)}</div>
          <div class="ptag" style="color:${tagColor}">${tagText}</div>
        </div>
        <span class="chev">›</span>
      </div></div>`;
  }).join("");
}

// ---- project detail ----
const LOG_COLS = [
  { key: "month", label: "Month" },
  { key: "date", label: "Date" },
  { key: "project", label: "Project", cls: "wide" },
  { key: "taskId", label: "Task ID" },
  { key: "taskNo", label: "Task No." },
  { key: "rate", label: "Rate/hr", cls: "num", type: "text" },        // informational
  { key: "hours", label: "Hours", type: "text", ph: "e.g. 2 hr, 30 min" }, // free text, not used in any calc
  { key: "usd", label: "USD", cls: "num", type: "number" },
  { key: "conv", label: "Conv. Rate", cls: "num", type: "number" },
  { key: "inr", label: "INR Recv", cls: "num", type: "number" },
  { key: "partner", label: "Partner", cls: "num", type: "number" },
  { key: "myShare", label: "My Share", cls: "num", type: "number" },
  { key: "bonus", label: "Bonus", cls: "num", type: "number" },
  { key: "receivedDate", label: "Received", type: "text", ph: "DD/MM/YYYY" }, // month it landed → funds that pool
  { key: "status", label: "Status", type: "select" },
];
const ALLOC_COLS = [
  { key: "date", label: "Date" },
  { key: "myShare", label: "My Share" },
  { key: "afterBonus", label: "After Bonus" },
  { key: "tax", label: "Tax 30%" },
  { key: "personal", label: "Personal 20%" },
  { key: "invest", label: "Invest 50%" },
];

function openProject(id) {
  const pr = EvalueStore.getProject(id);
  if (!pr) return;
  currentProjectId = id;
  $("projTitle").textContent = pr.name;
  renderLogGrid(pr);
  renderAllocGrid(pr);
  switchView("project", "projects");
}

function renderLogGrid(pr) {
  let h = "<thead><tr>" + LOG_COLS.map((c) => `<th>${c.label}</th>`).join("") + "<th></th></tr></thead><tbody>";
  if (!pr.log.length) {
    h += `<tr><td colspan="${LOG_COLS.length + 1}" class="grid-empty">No tasks yet — tap “+ Row”.</td></tr>`;
  } else {
    pr.log.forEach((row, ri) => {
      h += "<tr>" + LOG_COLS.map((c) => {
        if (c.type === "select") {
          const cls = "st-" + String(row.status || "Pending").replace(/\s/g, "");
          const opts = EvalueStore.STATUSES.map((s) => `<option ${s === row.status ? "selected" : ""}>${s}</option>`).join("");
          return `<td><select class="${cls}" data-ri="${ri}" data-field="status">${opts}</select></td>`;
        }
        const t = c.type === "number" ? "number" : "text";
        const extra = t === "number" ? 'inputmode="decimal" step="0.01"' : "";
        const ph = c.ph ? ` placeholder="${escapeHtml(c.ph)}"` : "";
        return `<td class="${c.cls || ""}"><input type="${t}" ${extra}${ph} data-ri="${ri}" data-field="${c.key}" value="${escapeHtml(row[c.key])}"></td>`;
      }).join("") + `<td class="rowtools"><button class="del" data-ri="${ri}" data-act="dellog" title="delete row">×</button></td></tr>`;
    });
  }
  $("logGrid").innerHTML = h + "</tbody>";
}

function renderAllocGrid(pr) {
  let h = "<thead><tr>" + ALLOC_COLS.map((c) => `<th>${c.label}</th>`).join("") + "<th></th></tr></thead><tbody>";
  if (!pr.allocation.length) {
    h += `<tr><td colspan="${ALLOC_COLS.length + 1}" class="grid-empty">Fills in automatically once work-log rows have dates &amp; amounts.</td></tr>`;
  } else {
    pr.allocation.forEach((row, ri) => {
      h += "<tr>" + ALLOC_COLS.map((c) => {
        if (c.key === "date") return `<td><input type="text" data-ri="${ri}" data-afield="date" value="${escapeHtml(row.date)}"></td>`;
        const ov = row.ov && row.ov[c.key];
        return `<td class="num ${ov ? "ov" : "auto"}"><input type="number" inputmode="decimal" step="0.01" data-ri="${ri}" data-afield="${c.key}" value="${escapeHtml(row[c.key])}"></td>`;
      }).join("") + `<td class="rowtools"><button data-ri="${ri}" data-act="resetalloc" title="reset row to auto">↻</button></td></tr>`;
    });
  }
  $("allocGrid").innerHTML = h + "</tbody>";
}

// ---------- navigation ----------
function switchView(name, nav) {
  nav = nav || name;
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  $("view-" + name).classList.add("active");
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === nav));
  // every section refreshes itself on entry
  if (name === "dash") render();          // always recompute the dashboard when opened
  else if (name === "expenses") renderDayList();
  else if (name === "projects") { renderEarnings(); renderProjects(); }
  else if (name === "income") { renderIncomes(); populateTransferSelects(); renderTransfers(); renderBudgetPanel(); }
  else if (name === "data") renderDataPanel();   // refresh export + live emergency balance
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------- events ----------
function wire() {
  $("rangeSel").addEventListener("change", onRangeChange);
  $("monthSel").addEventListener("change", () => { selectedMonth = $("monthSel").value || null; render(); });

  document.querySelectorAll(".nav button").forEach((b) =>
    b.addEventListener("click", () => switchView(b.dataset.view)));

  // category segmented control
  document.querySelectorAll("#catSeg button").forEach((b) =>
    b.addEventListener("click", () => {
      selectedCat = b.dataset.cat;
      document.querySelectorAll("#catSeg button").forEach((x) => x.classList.toggle("on", x === b));
    }));

  // add expense
  // add expense to the currently-open day
  $("addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      EvalueStore.addExpense(currentDay, selectedCat, $("exAmt").value, $("exNote").value);
      $("exAmt").value = ""; $("exNote").value = "";
      toast("Expense added ✓"); renderDayEntries();
    } catch (err) { toast(err.message, false); }
  });

  // create a new expense for ANY date (defaults to today, but editable)
  $("newExpenseBtn").addEventListener("click", () => {
    const input = prompt("New expense — which date? (DD/MM/YYYY)", TODAY);
    if (input == null) return;
    const date = input.trim();
    const real = /^\d{2}\/\d{2}\/\d{4}$/.test(date) && (() => {
      const [d, m, y] = date.split("/").map(Number); const dt = new Date(y, m - 1, d);
      return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
    })();
    if (!real) { toast("Enter a real date as DD/MM/YYYY", false); return; }
    openDay(date);
  });

  // expense sort + month filter (mirrors the Earned controls)
  $("expSort").addEventListener("change", () => { expSortKey = $("expSort").value; renderDayList(); });
  $("expSortDir").addEventListener("click", () => {
    expSortDir = expSortDir === "asc" ? "desc" : "asc";
    $("expSortDir").textContent = expSortDir === "asc" ? "↑ Asc" : "↓ Desc";
    renderDayList();
  });
  $("expMonthFilter").addEventListener("change", () => { expMonthFilter = $("expMonthFilter").value; renderDayList(); });

  // expense day list -> open a day; back to the list
  $("dayList").addEventListener("click", (e) => {
    const item = e.target.closest(".day-item"); if (!item) return;
    openDay(item.dataset.day);
  });
  $("dayBack").addEventListener("click", () => switchView("expenses"));

  // delete the whole day (not just one category entry)
  $("dayDelete").addEventListener("click", () => {
    if (!currentDay) return;
    const n = dayCount(currentDay);
    const msg = n
      ? `Delete the whole ${longDate(currentDay)} entry and its ${n} expense${n !== 1 ? "s" : ""}? This cannot be undone.`
      : `Delete the empty ${longDate(currentDay)} entry?`;
    if (!confirm(msg)) return;
    EvalueStore.deleteDay(currentDay);
    toast("Day deleted ✓");
    switchView("expenses");
  });

  // delete an expense from the open day
  $("dayEntries").addEventListener("click", (e) => {
    const btn = e.target.closest(".del"); if (!btn) return;
    try { EvalueStore.deleteExpense(currentDay, btn.dataset.cat, Number(btn.dataset.index)); toast("Deleted ✓"); renderDayEntries(); }
    catch (err) { toast(err.message, false); }
  });

  // ---- income sources ----
  $("newIncomeBtn").addEventListener("click", () => showIncomeForm(null));
  $("inFreq").addEventListener("change", syncIncomeFormFields);
  $("inCancelBtn").addEventListener("click", hideIncomeForm);
  $("incomeForm").addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      EvalueStore.saveIncome({
        id: editingIncomeId,
        name: $("inName").value,
        amount: $("inAmt").value,
        freq: {
          kind: $("inFreq").value,
          every: $("inEvery").value,
          on: $("inOn").value,
          weekday: $("inWeekday").value,
          anchor: $("inAnchor").value.trim(),
        },
        note: $("inNote").value,
      });
      toast(editingIncomeId ? "Source updated ✓" : "Income source added ✓");
      hideIncomeForm();
      renderIncomes(); renderBudgetPanel();
    } catch (err) { toast(err.message, false); }
  });
  $("incomeList").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-income-act]");
    const item = e.target.closest(".income-item");
    if (!item) return;
    const id = Number(item.dataset.id);
    if (btn && btn.dataset.incomeAct === "edit") {
      showIncomeForm(EvalueStore.getIncome(id));
    } else if (btn && btn.dataset.incomeAct === "toggle") {
      try {
        const s = EvalueStore.getIncome(id);
        EvalueStore.setIncomeActive(id, s.active === false);
        toast(s.active === false ? "Source paused" : "Source resumed ✓");
        renderIncomes(); renderBudgetPanel();
      } catch (err) { toast(err.message, false); }
    } else if (!btn) {
      showIncomeForm(EvalueStore.getIncome(id));   // tap row -> edit
    }
  });

  // budget: manual override + back-to-auto
  $("budgetForm").addEventListener("submit", (e) => {
    e.preventDefault();
    try { EvalueStore.setAllotment($("budMonth").value.trim(), $("budFood").value, $("budTravel").value, $("budExtra").value); toast("Override saved ✓"); renderBudgetPanel(); }
    catch (err) { toast(err.message, false); }
  });
  $("budgetClearBtn").addEventListener("click", () => {
    const m = $("budMonth").value.trim();
    try { EvalueStore.setAllotment(m, 0, 0, 0); $("budFood").value = $("budTravel").value = $("budExtra").value = ""; toast("Back to auto ✓"); renderBudgetPanel(); }
    catch (err) { toast(err.message, false); }
  });
  $("monthNoteSave").addEventListener("click", () => {
    try { EvalueStore.setMonthNote(CUR_MONTH, $("monthNote").value); toast("Note saved ✓"); renderBudgetPanel(); }
    catch (err) { toast(err.message, false); }
  });

  // move money between pools (tax/invest/emergency -> budget, a category, a pool)
  $("transferForm").addEventListener("submit", (e) => {
    e.preventDefault();
    let t;
    try {
      t = EvalueStore.addTransfer({
        date: $("tfDate").value.trim(), from: $("tfFrom").value, to: $("tfTo").value,
        amount: $("tfAmount").value, note: $("tfNote").value,
      });
    } catch (err) { toast(err.message, false); return; }
    $("tfAmount").value = ""; $("tfNote").value = "";
    // refresh what's on screen; the dashboard recomputes when it is opened
    renderTransfers(); renderBudgetPanel();
    const fin = computeWith(EvalueStore.getData(), EvalueStore.getSettings(), CUR_MONTH);
    const a = appliedTransfers(fin)[t.id];
    if (!a) toast("Saved — nothing in that pool to move yet", false);
    else if (a.applied < t.amount) toast(`Only ${fmt(a.applied)} was available — moved that ✓`);
    else toast(`Moved ${fmt(a.applied)} ✓`);
  });
  $("transferList").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-xfer]"); if (!btn) return;
    if (!confirm("Delete this transfer? The money goes back to the pool it came from.")) return;
    EvalueStore.deleteTransfer(Number(btn.dataset.xfer));
    toast("Transfer deleted ✓"); renderTransfers(); renderBudgetPanel();
  });

  // ---- projects ----
  $("newProjectBtn").addEventListener("click", () => {
    const name = prompt("New project name:");
    if (name == null) return;
    try { const pr = EvalueStore.createProject(name); renderProjects(); renderEarnings(); openProject(pr.id); toast("Project created ✓"); }
    catch (err) { toast(err.message, false); }
  });
  $("projectList").addEventListener("click", (e) => {
    const item = e.target.closest(".proj-item"); if (!item) return;
    openProject(Number(item.dataset.id));
  });
  $("projSort").addEventListener("change", () => { projSortKey = $("projSort").value; renderProjects(); });
  $("projFilter").addEventListener("change", () => { projStatusFilter = $("projFilter").value; renderProjects(); });
  $("projSortDir").addEventListener("click", () => {
    projSortDir = projSortDir === "asc" ? "desc" : "asc";
    $("projSortDir").textContent = projSortDir === "asc" ? "↑ Asc" : "↓ Desc";
    renderProjects();
  });
  $("projBack").addEventListener("click", () => switchView("projects"));
  // inline-edit the project name: tap the title (or ✏️) and type. Enter or tapping
  // away saves; Esc cancels. Nothing changes unless you actually edit it.
  let _origTitle = "";
  $("projRename").addEventListener("click", () => {
    $("projTitle").focus();
    document.getSelection().selectAllChildren($("projTitle"));
  });
  $("projTitle").addEventListener("focus", () => { _origTitle = $("projTitle").textContent; });
  $("projTitle").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); $("projTitle").blur(); }
    else if (e.key === "Escape") { e.preventDefault(); $("projTitle").textContent = _origTitle; $("projTitle").blur(); }
  });
  $("projTitle").addEventListener("paste", (e) => {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData("text");
    document.execCommand("insertText", false, text.replace(/\s+/g, " ").trim());
  });
  $("projTitle").addEventListener("blur", () => {
    const name = $("projTitle").textContent.trim();
    if (!currentProjectId || name === _origTitle.trim()) { $("projTitle").textContent = _origTitle; return; }
    if (!name) { $("projTitle").textContent = _origTitle; toast("Name can't be empty.", false); return; }
    try {
      const updated = EvalueStore.renameProject(currentProjectId, name);
      $("projTitle").textContent = updated.name;
      renderLogGrid(updated); renderEarnings();
      toast("Name updated ✓");
    } catch (err) { toast(err.message, false); $("projTitle").textContent = _origTitle; }
  });
  $("projDelete").addEventListener("click", () => {
    const pr = EvalueStore.getProject(currentProjectId); if (!pr) return;
    if (!confirm(`Delete project “${pr.name}” and all its rows? This cannot be undone.`)) return;
    EvalueStore.deleteProject(currentProjectId); toast("Project deleted");
    switchView("projects"); renderEarnings();
  });
  $("addLogBtn").addEventListener("click", () => {
    const pr = EvalueStore.addLogRow(currentProjectId);
    renderLogGrid(pr); renderAllocGrid(pr); renderEarnings();
  });
  $("recompAllocBtn").addEventListener("click", () => {
    const pr = EvalueStore.recomputeAllocation(currentProjectId);
    renderAllocGrid(pr); renderEarnings(); toast("Allocation recomputed ✓");
  });

  // log grid edits — commit on change (blur), patch in place to keep focus
  $("logGrid").addEventListener("change", (e) => {
    const el = e.target; const ri = Number(el.dataset.ri); const field = el.dataset.field;
    if (ri == null || !field) return;
    try {
      const pr = EvalueStore.updateLogCell(currentProjectId, ri, field, el.value);
      const row = pr.log[ri];
      // refresh the auto-derived cells in place (skip the one being edited / focused)
      for (const f of ["month", "inr", "partner", "myShare", "receivedDate"]) {
        if (f === field) continue;
        const inp = $("logGrid").querySelector(`input[data-ri="${ri}"][data-field="${f}"]`);
        if (inp && document.activeElement !== inp) inp.value = row[f];
      }
      if (field === "status") el.className = "st-" + String(row.status).replace(/\s/g, "");
      renderAllocGrid(pr); renderEarnings();
    } catch (err) { toast(err.message, false); }
  });
  $("logGrid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act='dellog']"); if (!btn) return;
    const pr = EvalueStore.deleteLogRow(currentProjectId, Number(btn.dataset.ri));
    renderLogGrid(pr); renderAllocGrid(pr); renderEarnings();
  });

  // allocation grid edits
  $("allocGrid").addEventListener("change", (e) => {
    const el = e.target; const ri = Number(el.dataset.ri); const field = el.dataset.afield;
    if (ri == null || !field) return;
    const pr = EvalueStore.updateAllocationCell(currentProjectId, ri, field, el.value);
    renderAllocGrid(pr); renderEarnings();
  });
  $("allocGrid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act='resetalloc']"); if (!btn) return;
    const pr = EvalueStore.resetAllocationRow(currentProjectId, Number(btn.dataset.ri));
    renderAllocGrid(pr); renderEarnings();
  });

  // export
  $("downloadBtn").addEventListener("click", downloadBackup);
  $("copyBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(EvalueStore.exportJSON()); toast("Copied ✓"); }
    catch { $("exportArea").select(); toast("Select + copy from the box", false); }
  });
  $("exportXlsxBtn").addEventListener("click", exportProjectsExcel);

  // import
  $("importFile").addEventListener("change", (e) => {
    const file = e.target.files[0]; if (!file) return;
    const r = new FileReader(); r.onload = () => { $("importArea").value = r.result; toast("File loaded — choose Replace or Merge"); }; r.readAsText(file);
  });
  $("importReplaceBtn").addEventListener("click", () => doImport(false));
  $("importMergeBtn").addEventListener("click", () => doImport(true));
  function doImport(merge) {
    try { EvalueStore.importJSON($("importArea").value, { merge }); toast(merge ? "Merged ✓" : "Replaced ✓"); render(); switchView("dash"); }
    catch (err) { toast(err.message, false); }
  }

  // settings (emergency cap / opening balance)
  $("settingsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    if ($("setEmerCap").value !== "") EvalueStore.setSetting("emergencyCap", $("setEmerCap").value);
    if ($("setEmerStart").value !== "") EvalueStore.setSetting("emergencyStart", $("setEmerStart").value);
    toast("Limits saved ✓"); renderEmergencyStatus();
  });

  // reset / wipe
  $("reseedBtn").addEventListener("click", () => {
    if (!confirm("Reset to the bundled (empty) start? This replaces current data on this phone.")) return;
    EvalueStore.resetToSeed(); toast("Reset ✓"); render();
  });
  $("wipeBtn").addEventListener("click", () => {
    if (!confirm("Wipe ALL data on this phone? This cannot be undone.")) return;
    EvalueStore.wipe(); toast("Wiped"); render();
  });
}

// ---------- backup ----------
function downloadBackup() {
  try {
    const where = saveTextFile("Evalue.json", "application/json", EvalueStore.exportJSON());
    toast(where === "Downloads" ? "Saved to Downloads/Evalue.json ✓" : "Downloaded Evalue.json ✓");
  } catch (err) { toast(err.message, false); }
}
function showBackupReminder() { $("backupReminder").hidden = false; }
function hideBackupReminder() { $("backupReminder").hidden = true; }

// ---------- lock screen + boot gating ----------
function showLock(which) {
  document.body.classList.add("locked");
  $("setupForm").hidden = which !== "setup";
  $("unlockForm").hidden = which !== "unlock";
  const f = which === "setup" ? "setupPass" : "unlockPass";
  setTimeout(() => { try { $(f).focus(); } catch (e) {} }, 60);
}
function route() {
  if (!EvalueStore.isInitialised()) return showLock("setup");
  if (!EvalueStore.isUnlocked()) return showLock("unlock");
  enterApp();
}
function enterApp() {
  document.body.classList.remove("locked");
  const st = EvalueStore.getSettings();
  $("setEmerCap").value = st.emergencyCap;
  $("setEmerStart").value = st.emergencyStart;
  render();   // boot onto the dashboard overview (view-dash is active in the HTML)
}
function wireLock() {
  $("setupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const p1 = $("setupPass").value, p2 = $("setupPass2").value, err = $("setupErr");
    if (p1.length < 6) { err.textContent = "Use at least 6 characters."; return; }
    if (p1 !== p2) { err.textContent = "Passwords don't match."; return; }
    err.textContent = "Encrypting…";
    try { await EvalueStore.createMaster(p1); $("setupPass").value = $("setupPass2").value = ""; err.textContent = ""; route(); showBackupReminder(); }
    catch (ex) { err.textContent = ex.message; }
  });
  $("unlockForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("unlockErr");
    err.textContent = "Checking…";
    try {
      const ok = await EvalueStore.unlock($("unlockPass").value);
      if (!ok) { err.textContent = "Wrong password."; return; }
      $("unlockPass").value = ""; err.textContent = ""; route();
    } catch (ex) { err.textContent = ex.message; }
  });
  $("forgotBtn").addEventListener("click", () => {
    if (!confirm("Reset wipes ALL data on this phone and lets you set a new password. This cannot be undone. Continue?")) return;
    EvalueStore.factoryReset(); route();
  });
  $("lockBtn").addEventListener("click", () => { EvalueStore.lock(); route(); });
  $("reminderExportBtn").addEventListener("click", () => { downloadBackup(); hideBackupReminder(); });
  $("reminderLaterBtn").addEventListener("click", hideBackupReminder);
  $("rescueAlertOk").addEventListener("click", () => { $("rescueAlert").hidden = true; });
}

// ---------- boot ----------
(function boot() {
  wireLock();
  wire();
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
  route();
})();
