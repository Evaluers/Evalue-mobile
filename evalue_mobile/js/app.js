/*
 * app.js — UI controller for the Evalue mobile PWA.
 * Reads/writes through EvalueStore (localStorage); renders charts with the
 * locally-bundled Chart.js. No network calls — works fully offline.
 */
"use strict";

const CATS = ["Food", "Travel", "Extra"];
const COLORS = { Food: "#f6b73c", Travel: "#4aa8ff", Extra: "#b07cff" };
const charts = {};
let DATA = EvalueStore.init();
let selectedCat = "Food";

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const fmt = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 });
const parseDMY = (s) => { const [d, m, y] = s.split("/").map(Number); return new Date(y, m - 1, d); };
const monthKey = (s) => { const [, m, y] = s.split("/"); return m + "/" + y; };
const monthLabel = (mk) => {
  const [m, y] = mk.split("/");
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
};
const sortDates = (a) => a.sort((x, y) => parseDMY(x) - parseDMY(y));
const sortMonths = (a) => a.sort((x, y) => {
  const [mx, yx] = x.split("/").map(Number), [my, yy] = y.split("/").map(Number);
  return yx - yy || mx - my;
});
const catTotal = (date, cat) => (DATA.data_by_date[date]?.[cat] || []).reduce((s, v) => s + v, 0);
const dayTotal = (date) => CATS.reduce((s, c) => s + catTotal(date, c), 0);

function activeDates() {
  let dates = sortDates(Object.keys(DATA.data_by_date));
  const sel = $("rangeSel").value;
  if (sel === "all" || !dates.length) return dates;
  const months = sel === "3" ? 3 : 1;
  const latest = parseDMY(dates[dates.length - 1]);
  const cutoff = new Date(latest.getFullYear(), latest.getMonth() - (months - 1), 1);
  return dates.filter((d) => parseDMY(d) >= cutoff);
}

function monthlySpend() {
  const out = {};
  for (const d of Object.keys(DATA.data_by_date)) {
    const mk = monthKey(d);
    out[mk] = out[mk] || { Food: 0, Travel: 0, Extra: 0 };
    for (const c of CATS) out[mk][c] += catTotal(d, c);
  }
  return out;
}

// ---------- toast ----------
function toast(msg, ok = true) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show " + (ok ? "ok" : "err");
  setTimeout(() => (t.className = "toast"), 2500);
}

// ---------- KPIs ----------
function renderKpis(dates) {
  const grand = { Food: 0, Travel: 0, Extra: 0 };
  let total = 0;
  for (const d of dates) for (const c of CATS) { const v = catTotal(d, c); grand[c] += v; total += v; }
  const months = sortMonths(Object.keys(DATA.saved_section || {}));
  const totalSaved = Object.values(DATA.saved_section || {}).reduce((a, b) => a + b, 0);
  const lastMonth = months[months.length - 1];
  const lastSaved = lastMonth ? DATA.saved_section[lastMonth] : 0;
  const avgDay = dates.length ? total / dates.length : 0;
  const topCat = CATS.reduce((a, b) => (grand[a] >= grand[b] ? a : b), "Food");

  const cards = [
    { label: "Total spent", value: fmt(total), sub: dates.length + " days" },
    { label: "Avg / day", value: fmt(avgDay), sub: "Top: " + topCat },
    { label: "Total saved", value: fmt(totalSaved), sub: totalSaved >= 0 ? "Net positive" : "Net negative", cls: totalSaved >= 0 ? "pos" : "neg" },
    { label: "Last month", value: fmt(lastSaved), sub: lastMonth ? monthLabel(lastMonth) : "—", cls: lastSaved >= 0 ? "pos" : "neg" },
  ];
  $("kpis").innerHTML = cards.map((c) => `
    <div class="kpi">
      <div class="label">${c.label}</div>
      <div class="value ${c.cls || ""}">${c.value}</div>
      <div class="sub">${c.sub}</div>
    </div>`).join("");
}

// ---------- charts ----------
Chart.defaults.color = "#8a96b3";
Chart.defaults.borderColor = "#263150";
Chart.defaults.font.family = "Inter, system-ui, sans-serif";
const gridOpt = { grid: { color: "rgba(38,49,80,.5)" } };
function mount(id, cfg) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), cfg);
}
const baseOpts = { responsive: true, maintainAspectRatio: false };

function renderDaily(dates) {
  const labels = dates.map((d) => parseDMY(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }));
  const bars = CATS.map((c) => ({
    type: "bar", label: c, data: dates.map((d) => catTotal(d, c)),
    backgroundColor: COLORS[c], stack: "s", borderRadius: 2,
  }));
  const line = {
    type: "line", label: "Total", data: dates.map(dayTotal),
    borderColor: "#e7ecf7", tension: .35, pointRadius: 0, borderWidth: 1.6, fill: false,
  };
  mount("dailyChart", {
    data: { labels, datasets: [...bars, line] },
    options: { ...baseOpts, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "top", labels: { boxWidth: 12, font: { size: 10 } } },
        tooltip: { callbacks: { label: (c) => c.dataset.label + ": " + fmt(c.parsed.y) } } },
      scales: { x: { stacked: true, ...gridOpt, ticks: { maxTicksLimit: 7, font: { size: 9 } } },
        y: { stacked: true, ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } },
  });
}

function renderCumulative(dates) {
  let run = 0; const data = dates.map((d) => (run += dayTotal(d)));
  const labels = dates.map((d) => parseDMY(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }));
  mount("cumChart", {
    type: "line",
    data: { labels, datasets: [{ label: "Cumulative", data, borderColor: "#6ea8ff",
      backgroundColor: "rgba(110,168,255,.18)", fill: true, tension: .3, pointRadius: 0, borderWidth: 2 }] },
    options: { ...baseOpts, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmt(c.parsed.y) } } },
      scales: { x: { ...gridOpt, ticks: { maxTicksLimit: 6, font: { size: 9 } } },
        y: { ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } },
  });
}

function renderDoughnut(dates) {
  const totals = CATS.map((c) => dates.reduce((a, d) => a + catTotal(d, c), 0));
  mount("doughnut", {
    type: "doughnut",
    data: { labels: CATS, datasets: [{ data: totals, backgroundColor: CATS.map((c) => COLORS[c]), borderColor: "#141a2e", borderWidth: 3 }] },
    options: { ...baseOpts, cutout: "60%",
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: { callbacks: { label: (c) => c.label + ": " + fmt(c.parsed) } } } },
  });
}

function renderSavings() {
  const months = sortMonths(Object.keys(DATA.saved_section || {}));
  const vals = months.map((m) => DATA.saved_section[m]);
  mount("savingsChart", {
    type: "bar",
    data: { labels: months.map(monthLabel), datasets: [{ data: vals,
      backgroundColor: vals.map((v) => (v >= 0 ? "rgba(52,211,153,.85)" : "rgba(251,113,133,.85)")), borderRadius: 5 }] },
    options: { ...baseOpts, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => fmt(c.parsed.y) } } },
      scales: { x: { ...gridOpt, ticks: { font: { size: 9 } } }, y: { ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } },
  });
}

function renderBudget() {
  const spend = monthlySpend();
  const months = sortMonths(Object.keys(DATA.monthly_allotment || {}));
  const budget = months.map((m) => CATS.reduce((a, c) => a + (DATA.monthly_allotment[m][c] || 0), 0));
  const actual = months.map((m) => CATS.reduce((a, c) => a + (spend[m]?.[c] || 0), 0));
  mount("budgetChart", {
    type: "bar",
    data: { labels: months.map(monthLabel), datasets: [
      { label: "Budget", data: budget, backgroundColor: "rgba(110,168,255,.55)", borderRadius: 4 },
      { label: "Actual", data: actual, backgroundColor: "rgba(176,124,255,.85)", borderRadius: 4 } ] },
    options: { ...baseOpts, plugins: { legend: { position: "top", labels: { boxWidth: 12, font: { size: 10 } } },
        tooltip: { callbacks: { label: (c) => c.dataset.label + ": " + fmt(c.parsed.y) } } },
      scales: { x: { ...gridOpt, ticks: { font: { size: 9 } } }, y: { ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } },
  });
}

function renderStack() {
  const spend = monthlySpend();
  const months = sortMonths(Object.keys(spend));
  mount("stackChart", {
    type: "bar",
    data: { labels: months.map(monthLabel), datasets: CATS.map((c) => ({
      label: c, data: months.map((m) => spend[m][c]), backgroundColor: COLORS[c], stack: "s", borderRadius: 2 })) },
    options: { ...baseOpts, plugins: { legend: { position: "top", labels: { boxWidth: 12, font: { size: 10 } } },
        tooltip: { callbacks: { label: (c) => c.dataset.label + ": " + fmt(c.parsed.y) } } },
      scales: { x: { stacked: true, ...gridOpt, ticks: { font: { size: 9 } } },
        y: { stacked: true, ...gridOpt, ticks: { callback: (v) => "₹" + v, font: { size: 9 } } } } },
  });
}

// ---------- recent list ----------
function renderRecent() {
  const rows = [];
  for (const date of Object.keys(DATA.data_by_date))
    for (const cat of CATS)
      (DATA.data_by_date[date][cat] || []).forEach((amt, index) => rows.push({ date, cat, amt, index }));
  rows.sort((a, b) => parseDMY(b.date) - parseDMY(a.date));
  const el = $("recentList");
  if (!rows.length) { el.innerHTML = `<div class="empty">No expenses yet — add one above.</div>`; return; }
  el.innerHTML = rows.slice(0, 80).map((r) => `
    <div class="entry">
      <div class="left">
        <span class="date">${r.date}</span>
        <span class="pill ${r.cat}">${r.cat}</span>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="amt">${fmt(r.amt)}</span>
        <button class="del" data-date="${r.date}" data-cat="${r.cat}" data-index="${r.index}">delete</button>
      </div>
    </div>`).join("");
}

// ---------- master render ----------
function render() {
  const dates = activeDates();
  $("subhead").textContent = dates.length
    ? `${dates[0]} → ${dates[dates.length - 1]} · ${dates.length} days`
    : "No data yet";
  renderKpis(dates);
  renderDaily(dates);
  renderCumulative(dates);
  renderDoughnut(dates);
  renderSavings();
  renderBudget();
  renderStack();
  renderRecent();
  $("exportArea").value = EvalueStore.exportJSON();
}

// ---------- navigation ----------
function switchView(name) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  $("view-" + name).classList.add("active");
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === name));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------- events ----------
function wire() {
  $("rangeSel").addEventListener("change", render);

  document.querySelectorAll(".nav button").forEach((b) =>
    b.addEventListener("click", () => switchView(b.dataset.view)));

  // category segmented control
  document.querySelectorAll("#catSeg button").forEach((b) =>
    b.addEventListener("click", () => {
      selectedCat = b.dataset.cat;
      document.querySelectorAll("#catSeg button").forEach((x) => x.classList.toggle("on", x === b));
    }));

  // add expense
  $("addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      DATA = EvalueStore.addExpense($("exDate").value.trim(), selectedCat, $("exAmt").value);
      $("exAmt").value = "";
      toast("Expense added ✓");
      render();
    } catch (err) { toast(err.message, false); }
  });

  // set budget
  $("budgetForm").addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      DATA = EvalueStore.setAllotment($("budMonth").value.trim(), $("budFood").value, $("budTravel").value, $("budExtra").value);
      toast("Budget saved ✓");
      render();
    } catch (err) { toast(err.message, false); }
  });

  // delete (event delegation)
  $("recentList").addEventListener("click", (e) => {
    const btn = e.target.closest(".del");
    if (!btn) return;
    try {
      DATA = EvalueStore.deleteExpense(btn.dataset.date, btn.dataset.cat, Number(btn.dataset.index));
      toast("Deleted ✓");
      render();
    } catch (err) { toast(err.message, false); }
  });

  // export
  $("downloadBtn").addEventListener("click", () => {
    const blob = new Blob([EvalueStore.exportJSON()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Evalue.json";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Downloaded Evalue.json ✓");
  });
  $("copyBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(EvalueStore.exportJSON()); toast("Copied ✓"); }
    catch { $("exportArea").select(); toast("Select + copy from the box", false); }
  });

  // import
  $("importFile").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = () => { $("importArea").value = r.result; toast("File loaded — choose Replace or Merge"); };
    r.readAsText(file);
  });
  $("importReplaceBtn").addEventListener("click", () => doImport(false));
  $("importMergeBtn").addEventListener("click", () => doImport(true));
  function doImport(merge) {
    try {
      DATA = EvalueStore.importJSON($("importArea").value, { merge });
      toast(merge ? "Merged ✓" : "Replaced ✓");
      render();
      switchView("dash");
    } catch (err) { toast(err.message, false); }
  }

  // reset / wipe
  $("reseedBtn").addEventListener("click", () => {
    if (!confirm("Reset to the bundled snapshot? This replaces current data on this phone.")) return;
    DATA = EvalueStore.resetToSeed(); toast("Reset to seed ✓"); render();
  });
  $("wipeBtn").addEventListener("click", () => {
    if (!confirm("Wipe ALL data on this phone? This cannot be undone.")) return;
    DATA = EvalueStore.wipe(); toast("Wiped"); render();
  });
}

// ---------- boot ----------
(function init() {
  // prefill add-date with the latest tracked day
  const dates = sortDates(Object.keys(DATA.data_by_date));
  if (dates.length) $("exDate").value = dates[dates.length - 1];
  wire();
  render();

  // register service worker for true offline (works on next loads even if this fails)
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () =>
      navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
