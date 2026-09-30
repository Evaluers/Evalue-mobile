/*
 * store.js — the phone's local data layer for Evalue.
 * ===================================================
 * Everything lives in the phone's own localStorage. Nothing is sent anywhere,
 * so the app is fully functional offline.
 *
 *   localStorage["evalue_data"] -> {
 *       data_by_date,      // expenses  (same schema as desktop Evalue.json)
 *       monthly_allotment, // budgets
 *       saved_section,     // committed monthly savings (legacy desktop field)
 *       income_sources,    // recurring income streams (stipend, salary, …)
 *       month_notes,       // { "MM/YYYY": { manual, auto: [ {date, sig, text} ] } }
 *       earnings: {        // freelancing module
 *         projects: [ {
 *           id, name, created,
 *           log:        [ Template-1 work-log rows ],
 *           allocation: [ Template-2 allocation rows (auto + manual) ]
 *         } ],
 *         nextId
 *       },
 *       transfers: [ { id, date, from, to, amount, note } ],  // manual pool moves
 *       nextTransferId
 *   }
 *
 * A transfer moves money OUT of Tax / Invest / Emergency and places it in the
 * budget (or one category), another pool, or the emergency fund — the
 * "modular distribution of funds" the pools card surfaces. finance.js applies
 * them chronologically, so past-month snapshots stay truthful.
 *
 * The data_by_date / allotment / saved_section parts stay 1:1 with the desktop
 * Evalue.json. The earnings + income_sources parts are phone-side.
 */
"use strict";

const EvalueStore = (function () {
  const KEY = "evalue_data";        // AES-GCM blob "iv:ciphertext"
  const META_KEY = "evalue_meta";   // {master_salt, master_verifier, enc_salt, iterations}
  const CATS = ["Food", "Travel", "Extra"];
  const STATUSES = ["Received", "Pending", "Under Processing"];
  const TAX_RATE = 0.30, PERSONAL_RATE = 0.20, INVEST_RATE = 0.50;
  // Income frequency kinds — the schedule model is open: add a kind here and
  // a case in incomesBetween() and the whole app picks it up.
  const INCOME_FREQS = ["monthly", "weekly", "fortnightly", "once", "custom_days"];
  // Manual fund moves ("modular distribution"): which pools money can be pulled
  // OUT of, and where it can be placed. Every pool here is a real balance the
  // finance engine computes — see finance.js `transfers`.
  const MOVE_FROM = ["Tax", "Invest", "Emergency"];
  const MOVE_TO = ["Budget", "Food", "Travel", "Extra", "Emergency", "Invest", "Tax"];

  let _data = null;
  let _aesKey = null;                 // in memory only; forgotten on lock / close
  let _persistChain = Promise.resolve();

  // ----------------------------------------------- income sources (modular)
  // Each source is a self-contained schedule. incomesBetween(a, b) resolves
  // every active source into concrete {date, amount} landings the app can
  // render, budget with, or export. Adding a new frequency kind = one case here.
  const DAY_MS = 86400000;
  function _clampDay(y, m0, day) {           // m0 = 0-based month
    const dim = new Date(y, m0 + 1, 0).getDate();
    return Math.min(Math.max(1, day | 0), dim);
  }
  function _parseDMY(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || "");
    return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
  }
  function _dmy(dt) {
    const p = (n) => String(n).padStart(2, "0");
    return `${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()}`;
  }

  /** Occurrences of source `s` with from < d <= to (inclusive `to`). */
  function incomesBetween(s, from, to) {
    if (!s || s.active === false || !(num(s.amount) > 0)) return [];
    const end = _parseDMY(to); if (!end) return [];
    const start = _parseDMY(from) || new Date(1970, 0, 1);
    const f = s.freq || {};
    const out = [];
    const push = (dt) => {
      if (dt && dt > start && dt <= end) out.push({ date: _dmy(dt), amount: round2(num(s.amount)) });
      return out.length < 400;             // safety valve for absurd schedules
    };

    switch (f.kind) {
      case "monthly": {
        const every = Math.max(1, f.every | 0 || 1);
        // walk months from the source's creation month up to `end`; occurrences
        // before the source existed are never generated
        const created = _parseDMY(s.created) || end;
        for (let dt = new Date(created.getFullYear(), created.getMonth(), 1), guard = 0; guard < 1200; guard++, dt.setMonth(dt.getMonth() + 1)) {
          const y = dt.getFullYear(), m0 = dt.getMonth();
          if ((m0 + y * 12 - (created.getFullYear() * 12 + created.getMonth())) % every !== 0) continue;
          const occ = new Date(y, m0, _clampDay(y, m0, f.on || 1));
          if (occ < created) continue;       // e.g. created 28th, "on the 1st" -> first is next month
          if (!push(occ)) break;
        }
        break;
      }
      case "weekly": {
        const every = Math.max(1, f.every | 0 || 1), wd = f.weekday | 0;
        const created = _parseDMY(s.created) || end;
        let dt = new Date(created);
        dt.setDate(dt.getDate() + ((wd - dt.getDay() + 7) % 7));   // first matching weekday
        for (let guard = 0; guard < 520; guard++, dt.setDate(dt.getDate() + 7 * every)) {
          if (!push(new Date(dt))) break;
        }
        break;
      }
      case "fortnightly": {
        const anchor = _parseDMY(f.anchor) || _parseDMY(s.created) || end;
        let dt = new Date(anchor);
        for (let guard = 0; guard < 520; guard++, dt.setDate(dt.getDate() + 14)) {
          if (!push(new Date(dt))) break;
        }
        break;
      }
      case "once": {
        push(_parseDMY(f.on) || _parseDMY(s.created));
        break;
      }
      case "custom_days": {
        const every = Math.max(1, f.every | 0 || 1);
        const anchor = _parseDMY(f.anchor) || _parseDMY(s.created) || end;
        let dt = new Date(anchor);
        for (let guard = 0; guard < 4000; guard++, dt.setDate(dt.getDate() + every)) {
          if (!push(new Date(dt))) break;
        }
        break;
      }
      default: break;                      // unknown kind -> contributes nothing
    }
    // chronological sort (DD/MM/YYYY strings compare wrong lexicographically)
    return out.sort((a, b) => (_parseDMY(a.date) || 0) - (_parseDMY(b.date) || 0));
  }

  /** Next landing of a source strictly after `from` ("DD/MM/YYYY"), or null. */
  function nextIncomeOn(s, from) {
    const horizon = _dmy(new Date(Date.now() + 370 * DAY_MS));
    const hits = incomesBetween(s, from, horizon);
    return hits.length ? hits[0] : null;
  }

  function _normaliseIncome(s) {
    const f = (s && typeof s.freq === "object") ? s.freq : {};
    return {
      id: s && typeof s.id === "number" ? s.id : 0,
      name: String((s && s.name) || "Income").trim() || "Income",
      amount: num(s && s.amount),
      freq: {
        kind: INCOME_FREQS.includes(f.kind) ? f.kind : "monthly",
        every: num(f.every) || 1,
        on: num(f.on) || 1,
        weekday: num(f.weekday) || 0,
        anchor: typeof f.anchor === "string" ? f.anchor : "",
      },
      active: s ? s.active !== false : true,
      color: String((s && s.color) || "var(--good)"),
      note: String((s && s.note) || ""),
      created: (s && typeof s.created === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(s.created)) ? s.created : today(),
    };
  }

  function listIncomes() { return getData().income_sources; }
  function getIncome(id) { return getData().income_sources.find((s) => s.id === id) || null; }

  /**
   * Create/edit an income source. Pass id=0 (or omit) to create. The schedule
   * object is validated per kind, so new kinds only need validation here.
   */
  function saveIncome(src) {
    src = src || {};
    const name = String(src.name || "").trim();
    if (!name) throw new Error("Give the income a name.");
    if (!(num(src.amount) > 0)) throw new Error("Amount must be greater than zero.");
    const freq = src.freq || {};
    const kind = INCOME_FREQS.includes(freq.kind) ? freq.kind : "monthly";
    if (kind === "once" && !_validDate(String(freq.on || "")))
      throw new Error("One-time income needs a real date (DD/MM/YYYY).");
    if (kind === "monthly" && !(num(freq.on) >= 1 && num(freq.on) <= 31))
      throw new Error("Monthly income needs a day of month between 1 and 31.");
    let s = getIncome(src.id);
    if (!s) {
      s = { id: getData().income_next_id++ };
      getData().income_sources.push(s);
    }
    Object.assign(s, _normaliseIncome({
      ...s,
      name,
      amount: num(src.amount),
      freq: { kind, every: freq.every, on: freq.on, weekday: freq.weekday, anchor: freq.anchor },
      active: src.active !== false,
      color: src.color,
      note: src.note,
      created: s.created || today(),
    }));
    _persist();
    return s;
  }

  function setIncomeActive(id, active) {
    const s = getIncome(id);
    if (!s) throw new Error("Income source not found.");
    s.active = !!active;
    _persist();
    return s;
  }

  function deleteIncome(id) {
    const e = getData();
    const i = e.income_sources.findIndex((s) => s.id === id);
    if (i < 0) throw new Error("Income source not found.");
    e.income_sources.splice(i, 1);
    _persist();
    return e;
  }

  // ------------------------------------------------------------------ dates
  function today() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`; // DD/MM/YYYY
  }
  function monthOf(dmy) {
    // "DD/MM/YYYY" -> "MM/YYYY"
    const m = /^\d{2}\/(\d{2})\/(\d{4})$/.exec(dmy || "");
    return m ? `${m[1]}/${m[2]}` : "";
  }
  function num(v) {
    const n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }
  function round2(n) {
    return Math.round((num(n) + Number.EPSILON) * 100) / 100;
  }

  // ----------------------------------------------- lock / encryption layer
  function isInitialised() { return !!localStorage.getItem(META_KEY); }
  function isUnlocked() { return _aesKey !== null && _data !== null; }
  function _loadMeta() { const r = localStorage.getItem(META_KEY); return r ? JSON.parse(r) : null; }
  function _seedData() {
    const seed = (typeof EVALUE_SEED !== "undefined") ? EVALUE_SEED : {};
    return _normalise(JSON.parse(JSON.stringify(seed)));
  }

  // First run: set the master password, derive the key, encrypt the initial data.
  async function createMaster(master) {
    const masterSalt = EvalueCrypto.randomBytes(16);
    const encSalt = EvalueCrypto.randomBytes(16);
    const verifier = await EvalueCrypto.hashMaster(master, masterSalt, EvalueCrypto.ITERATIONS);
    localStorage.setItem(META_KEY, JSON.stringify({
      master_salt: EvalueCrypto.bytesToHex(masterSalt),
      master_verifier: EvalueCrypto.bytesToHex(verifier),
      enc_salt: EvalueCrypto.bytesToHex(encSalt),
      iterations: EvalueCrypto.ITERATIONS,
    }));
    _aesKey = await EvalueCrypto.deriveAesKey(master, encSalt, EvalueCrypto.ITERATIONS);
    // migrate any pre-existing PLAINTEXT data (legacy), else start from the seed
    _data = _seedData();
    const raw = localStorage.getItem(KEY);
    if (raw && raw.indexOf(":") === -1) {
      try { _data = _normalise(JSON.parse(raw)); } catch (e) { /* not legacy json */ }
    }
    await _persistNow();
    return true;
  }

  // Unlock: verify the master, derive the key, decrypt the data into memory.
  async function unlock(master) {
    const meta = _loadMeta();
    if (!meta) return false;
    const ok = await EvalueCrypto.verifyMaster(
      master, EvalueCrypto.hexToBytes(meta.master_salt), meta.iterations,
      EvalueCrypto.hexToBytes(meta.master_verifier));
    if (!ok) return false;
    _aesKey = await EvalueCrypto.deriveAesKey(master, EvalueCrypto.hexToBytes(meta.enc_salt), meta.iterations);
    const blob = localStorage.getItem(KEY);
    _data = blob ? _normalise(await EvalueCrypto.decryptJSON(_aesKey, blob)) : _seedData();
    return true;
  }

  function lock() { _aesKey = null; _data = null; }

  // Forgot password: wipe meta + data so a new password can be set (data is lost).
  function factoryReset() {
    localStorage.removeItem(META_KEY);
    localStorage.removeItem(KEY);
    _aesKey = null; _data = null;
  }

  function _normalise(d) {
    d = d || {};
    d.data_by_date = d.data_by_date || {};
    d.monthly_allotment = d.monthly_allotment || {};
    d.saved_section = d.saved_section || {};
    // expenses are now {amount, note}; migrate any legacy bare numbers
    for (const date of Object.keys(d.data_by_date)) {
      const day = d.data_by_date[date] || {};
      for (const c of CATS) {
        if (!Array.isArray(day[c])) day[c] = [];
        day[c] = day[c].map((e) => (e && typeof e === "object")
          ? { amount: num(e.amount), note: e.note || "" }
          : { amount: num(e), note: "" });
      }
      d.data_by_date[date] = day;
    }
    // settings (emergency-fund cap etc.)
    d.settings = d.settings || {};
    if (typeof d.settings.emergencyCap !== "number") d.settings.emergencyCap = 50000;
    if (typeof d.settings.emergencyStart !== "number") d.settings.emergencyStart = 0;
    // income sources (recurring streams)
    if (!Array.isArray(d.income_sources)) d.income_sources = [];
    if (typeof d.income_next_id !== "number")
      d.income_next_id = d.income_sources.reduce((m, s) => Math.max(m, s.id || 0), 0) + 1;
    d.income_sources = d.income_sources.map(_normaliseIncome);
    // earnings module
    d.earnings = d.earnings || {};
    if (!Array.isArray(d.earnings.projects)) d.earnings.projects = [];
    if (typeof d.earnings.nextId !== "number") {
      d.earnings.nextId = d.earnings.projects.reduce((m, p) => Math.max(m, p.id || 0), 0) + 1;
    }
    for (const pr of d.earnings.projects) {
      if (!Array.isArray(pr.log)) pr.log = [];
      if (!Array.isArray(pr.allocation)) pr.allocation = [];
      pr.log.forEach(_normaliseLogRow);
    }
    // per-month notes: { "MM/YYYY": { manual: "text", auto: [ {date, sig, text}, ... ] } }
    d.month_notes = d.month_notes || {};
    for (const mk of Object.keys(d.month_notes)) {
      const e = d.month_notes[mk];
      d.month_notes[mk] = {
        manual: (e && typeof e.manual === "string") ? e.manual : (typeof e === "string" ? e : ""),
        auto: (e && Array.isArray(e.auto)) ? e.auto : [],
      };
    }
    // manual fund transfers: [ { id, date, from, to, amount, note } ]
    d.transfers = (Array.isArray(d.transfers) ? d.transfers : []).map(_normaliseTransfer);
    let nextTransferId = d.transfers.reduce((m, t) => Math.max(m, t.id || 0), 0) + 1;
    for (const t of d.transfers) if (!t.id) t.id = nextTransferId++;   // backfill ids on legacy rows
    d.nextTransferId = Math.max(nextTransferId, Number(d.nextTransferId) || 0);
    return d;
  }

  function _normaliseTransfer(t) {
    t = (t && typeof t === "object") ? t : {};
    return {
      id: Number(t.id) || 0,
      date: typeof t.date === "string" ? t.date : "",
      from: MOVE_FROM.includes(t.from) ? t.from : "Tax",
      to: MOVE_TO.includes(t.to) ? t.to : "Budget",
      amount: round2(t.amount),
      note: typeof t.note === "string" ? t.note : "",
    };
  }

  function _normaliseLogRow(r) {
    const keys = ["month","date","project","taskId","taskNo","rate","hours","usd","conv",
                  "inr","partner","myShare","bonus","receivedDate","status"];
    for (const k of keys) if (!(k in r)) r[k] = (k === "status") ? "Pending" : "";
    if (typeof r.myShareManual !== "boolean") r.myShareManual = false;
    if (typeof r.partnerManual !== "boolean") r.partnerManual = false;
    if (typeof r.inrManual !== "boolean") r.inrManual = false;
    return r;
  }

  // encrypt + save (serialized so rapid writes don't race each other)
  async function _persistNow() {
    if (!_aesKey || !_data) return;
    const blob = await EvalueCrypto.encryptJSON(_aesKey, _data);
    localStorage.setItem(KEY, blob);
  }
  function _persist() {
    _persistChain = _persistChain.then(_persistNow).catch((e) => console.warn("persist failed", e));
  }
  function getData() { return _data; }   // null until unlocked

  // ----------------------------------------------------------- expense side
  function _validDate(s) {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(s || "")) return false;
    const [d, m, y] = s.split("/").map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function addExpense(date, category, amount, note) {
    if (!_validDate(date)) throw new Error("Date must be DD/MM/YYYY and a real date.");
    if (!CATS.includes(category)) throw new Error("Category must be Food, Travel or Extra.");
    amount = Number(amount);
    if (!(amount > 0)) throw new Error("Amount must be greater than zero.");
    const day = _data.data_by_date[date] || { Food: [], Travel: [], Extra: [] };
    for (const c of CATS) if (!Array.isArray(day[c])) day[c] = [];
    day[category].push({ amount, note: (note || "").trim() });
    _data.data_by_date[date] = day;
    _persist();
    return _data;
  }

  function deleteExpense(date, category, index) {
    const day = _data.data_by_date[date];
    if (!day) throw new Error("That date has no entries.");
    const bucket = day[category] || [];
    if (index < 0 || index >= bucket.length) throw new Error("Index out of range.");
    bucket.splice(index, 1);
    _persist();
    return _data;
  }

  // remove an entire day (the date and all its category buckets) from the log
  function deleteDay(date) {
    delete _data.data_by_date[date];
    _persist();
    return _data;
  }

  function setAllotment(month, food, travel, extra) {
    if (!/^\d{2}\/\d{4}$/.test(month || "")) throw new Error("Month must be MM/YYYY.");
    _data.monthly_allotment[month] = {
      Food: parseInt(food, 10) || 0,
      Travel: parseInt(travel, 10) || 0,
      Extra: parseInt(extra, 10) || 0,
    };
    _persist();
    return _data;
  }

  function setSaved(month, value) {
    if (!/^\d{2}\/\d{4}$/.test(month || "")) throw new Error("Month must be MM/YYYY.");
    _data.saved_section[month] = Number(value) || 0;
    _persist();
    return _data;
  }

  // ---- per-month notes (manual notes + an auto-log of budget rebalances) ----
  function getMonthNotes(month) { const mn = getData().month_notes || {}; return mn[month] || { manual: "", auto: [] }; }
  function setMonthNote(month, text) {
    if (!/^\d{2}\/\d{4}$/.test(month || "")) throw new Error("Month must be MM/YYYY.");
    const cur = _data.month_notes[month] || { manual: "", auto: [] };
    cur.manual = String(text == null ? "" : text);
    _data.month_notes[month] = cur;
    _persist();
    return cur;
  }
  // append an auto-log line, but only if the situation changed since the last entry (sig dedupe)
  function addMonthAutoLog(month, sig, text) {
    if (!/^\d{2}\/\d{4}$/.test(month || "")) return false;
    const cur = _data.month_notes[month] || { manual: "", auto: [] };
    const last = cur.auto[cur.auto.length - 1];
    if (last && last.sig === String(sig)) return false;   // unchanged -> don't spam the log
    cur.auto.push({ date: today(), sig: String(sig), text: String(text) });
    _data.month_notes[month] = cur;
    _persist();
    return true;
  }

  // ---- settings (emergency-fund cap & opening balance) ----
  function getSettings() { return getData().settings; }
  function setSetting(key, value) { _data.settings[key] = num(value); _persist(); return _data.settings; }

  // ---- manual fund transfers (move money out of a pool and place it elsewhere) ----
  function listTransfers() { return getData().transfers; }

  function addTransfer({ date, from, to, amount, note } = {}) {
    if (!_validDate(date)) throw new Error("Date must be DD/MM/YYYY and a real date.");
    if (!MOVE_FROM.includes(from)) throw new Error("Money can only be moved out of Tax, Invest or Emergency.");
    if (!MOVE_TO.includes(to)) throw new Error("Pick where the money should go (Budget, a category, Emergency, Invest or Tax).");
    if (from === to) throw new Error("Pick two different pools to move between.");
    amount = Number(amount);
    if (!(amount > 0)) throw new Error("Amount must be greater than zero.");
    const t = {
      id: _data.nextTransferId++, date, from, to,
      amount: round2(amount), note: (note || "").trim(),
    };
    _data.transfers.push(t);
    _persist();
    return t;
  }

  function deleteTransfer(id) {
    _data.transfers = _data.transfers.filter((t) => t.id !== Number(id));
    _persist();
    return _data;
  }

  // ====================================================== EARNINGS / PROJECTS
  function listProjects() { return getData().earnings.projects; }
  function getProject(id) { return getData().earnings.projects.find((p) => p.id === id) || null; }

  function createProject(name) {
    name = (name || "").trim();
    if (!name) throw new Error("Give the project a name.");
    const e = _data.earnings;
    if (e.projects.some((p) => p.name.toLowerCase() === name.toLowerCase()))
      throw new Error("A project with that name already exists.");
    const pr = { id: e.nextId++, name, created: today(), log: [], allocation: [] };
    e.projects.push(pr);
    _persist();
    return pr;
  }

  function renameProject(id, name) {
    const pr = getProject(id);
    if (!pr) throw new Error("Project not found.");
    name = (name || "").trim();
    if (!name) throw new Error("Name cannot be empty.");
    const old = pr.name;
    pr.name = name;
    for (const r of pr.log) if (r.project === old) r.project = name; // keep the per-row label in sync
    _persist();
    return pr;
  }

  function deleteProject(id) {
    _data.earnings.projects = _data.earnings.projects.filter((p) => p.id !== id);
    _persist();
    return _data;
  }

  // -------- Template 1: work log --------
  function addLogRow(id) {
    const pr = getProject(id);
    if (!pr) throw new Error("Project not found.");
    const t = today();
    const row = _normaliseLogRow({
      month: monthOf(t), date: t, project: pr.name, status: "Pending",
    });
    pr.log.push(row);
    _recompute(pr);
    _persist();
    return pr;
  }

  function updateLogCell(id, rowIndex, field, value) {
    const pr = getProject(id);
    if (!pr) throw new Error("Project not found.");
    const row = pr.log[rowIndex];
    if (!row) throw new Error("Row not found.");

    row[field] = value;

    if (field === "date") row.month = monthOf(value) || row.month;
    if (field === "inr") row.inrManual = String(value).trim() !== "";
    if (field === "partner") row.partnerManual = String(value).trim() !== "";
    if (field === "myShare") row.myShareManual = String(value).trim() !== "";

    // 1) INR Received = USD earned × Conversion Rate (unless INR typed manually)
    if ((field === "usd" || field === "conv") && !row.inrManual) {
      row.inr = round2(num(row.usd) * num(row.conv));
    }
    // 2) Partner Share = 45% of INR (unless typed)
    if (!row.partnerManual && (field === "usd" || field === "conv" || field === "inr")) {
      row.partner = round2(num(row.inr) * 0.45);
    }
    // 3) My Share = INR − Partner  (= 55% by default, unless typed)
    if (!row.myShareManual && (field === "usd" || field === "conv" || field === "inr" || field === "partner")) {
      row.myShare = round2(num(row.inr) - num(row.partner));
    }
    // when a payment is marked Received, default its Received Date to today (editable);
    // the Received Date's month decides which budget pool it funds.
    if (field === "status" && value === "Received" && !row.receivedDate) {
      row.receivedDate = today();
    }
    // (Rate/hr and Hours are informational only — never used in any calculation)
    _recompute(pr);
    _persist();
    return pr;
  }

  function deleteLogRow(id, rowIndex) {
    const pr = getProject(id);
    if (!pr) throw new Error("Project not found.");
    pr.log.splice(rowIndex, 1);
    _recompute(pr);
    _persist();
    return pr;
  }

  // -------- Template 2: allocation (auto-filled, manually overridable) --------
  const ALLOC_FIELDS = ["myShare", "afterBonus", "tax", "personal", "invest"];

  function _recompute(pr) {
    // aggregate the work log per date
    const byDate = {};
    for (const r of pr.log) {
      const d = r.date;
      if (!_validDate(d)) continue;
      byDate[d] = byDate[d] || { myShare: 0, bonus: 0 };
      byDate[d].myShare += num(r.myShare);
      byDate[d].bonus += num(r.bonus);
    }
    // index existing allocation rows so manual overrides survive
    const prev = {};
    for (const a of pr.allocation) prev[a.date] = a;

    const dates = Object.keys(byDate).sort((a, b) => {
      const pa = a.split("/").map(Number), pb = b.split("/").map(Number);
      return new Date(pa[2], pa[1] - 1, pa[0]) - new Date(pb[2], pb[1] - 1, pb[0]);
    });

    const out = [];
    for (const d of dates) {
      const agg = byDate[d];
      const after = agg.myShare + agg.bonus;
      const auto = {
        date: d,
        myShare: round2(agg.myShare),
        afterBonus: round2(after),
        tax: round2(after * TAX_RATE),
        personal: round2(after * PERSONAL_RATE),
        invest: round2(after * INVEST_RATE),
      };
      const old = prev[d];
      const ov = (old && old.ov) ? old.ov : {};
      for (const f of ALLOC_FIELDS) if (ov[f]) auto[f] = old[f]; // keep manual cells
      auto.ov = ov;
      out.push(auto);
    }
    // preserve any purely-manual allocation rows whose date isn't in the log
    for (const a of pr.allocation) {
      if (!byDate[a.date] && a.ov && Object.keys(a.ov).length) out.push(a);
    }
    pr.allocation = out;
  }

  function updateAllocationCell(id, rowIndex, field, value) {
    const pr = getProject(id);
    if (!pr) throw new Error("Project not found.");
    const row = pr.allocation[rowIndex];
    if (!row) throw new Error("Row not found.");
    if (field === "date") { row.date = value; }
    else { row[field] = round2(value); row.ov = row.ov || {}; row.ov[field] = true; }
    _persist();
    return pr;
  }

  function resetAllocationRow(id, rowIndex) {
    const pr = getProject(id);
    if (!pr) return pr;
    const row = pr.allocation[rowIndex];
    if (row) row.ov = {};
    _recompute(pr);
    _persist();
    return pr;
  }

  function recomputeAllocation(id) {
    const pr = getProject(id);
    if (!pr) return pr;
    for (const a of pr.allocation) a.ov = {};
    _recompute(pr);
    _persist();
    return pr;
  }

  // ----------------------------------------------------- export / import / reset
  function exportJSON() { return JSON.stringify(getData(), null, 2); }

  function importJSON(text, { merge = false } = {}) {
    let incoming;
    try { incoming = _normalise(JSON.parse(text)); }
    catch (e) { throw new Error("That doesn't look like valid Evalue JSON."); }
    if (!merge) {
      _data = incoming;
    } else {
      Object.assign(_data.data_by_date, incoming.data_by_date);
      Object.assign(_data.monthly_allotment, incoming.monthly_allotment);
      Object.assign(_data.saved_section, incoming.saved_section);
      Object.assign(_data.month_notes, incoming.month_notes);
      // merge income sources by (name+kind), incoming wins on conflict
      for (const is of incoming.income_sources || []) {
        const twin = _data.income_sources.find(
          (s) => s.name.toLowerCase() === is.name.toLowerCase() && s.freq.kind === is.freq.kind);
        if (twin) Object.assign(twin, is, { id: twin.id });
        else {
          is.id = _data.income_next_id++;
          _data.income_sources.push(_normaliseIncome(is));
        }
      }
      // transfers have no natural key, so append them and skip exact duplicates
      // (re-importing the same backup must not double the moves)
      const seen = new Set(_data.transfers.map((t) => `${t.date}|${t.from}|${t.to}|${t.amount}|${t.note}`));
      for (const t of incoming.transfers) {
        const key = `${t.date}|${t.from}|${t.to}|${t.amount}|${t.note}`;
        if (seen.has(key)) continue;
        seen.add(key);
        t.id = _data.nextTransferId++;
        _data.transfers.push(t);
      }
      // merge projects by name (incoming wins)
      const byName = {};
      _data.earnings.projects.forEach((p) => (byName[p.name.toLowerCase()] = p));
      for (const ip of incoming.earnings.projects) {
        const k = ip.name.toLowerCase();
        if (byName[k]) Object.assign(byName[k], ip, { id: byName[k].id });
        else { ip.id = _data.earnings.nextId++; _data.earnings.projects.push(ip); }
      }
    }
    _persist();
    return _data;
  }

  function resetToSeed() {
    const seed = (typeof EVALUE_SEED !== "undefined")
      ? JSON.parse(JSON.stringify(EVALUE_SEED)) : {};
    _data = _normalise(seed);
    _persist();
    return _data;
  }

  function wipe() { _data = _normalise({}); _persist(); return _data; }   // keeps the password

  return {
    CATS, STATUSES, TAX_RATE, PERSONAL_RATE, INVEST_RATE, INCOME_FREQS, MOVE_FROM, MOVE_TO,
    today, monthOf, num, round2,
    // lock / encryption
    isInitialised, isUnlocked, createMaster, unlock, lock, factoryReset,
    getData,
    addExpense, deleteExpense, deleteDay, setAllotment, setSaved,
    getMonthNotes, setMonthNote, addMonthAutoLog,
    getSettings, setSetting,
    // income sources
    listIncomes, getIncome, saveIncome, setIncomeActive, deleteIncome,
    incomesBetween, nextIncomeOn,
    // manual fund moves
    listTransfers, addTransfer, deleteTransfer,
    // earnings
    listProjects, getProject, createProject, renameProject, deleteProject,
    addLogRow, updateLogCell, deleteLogRow,
    updateAllocationCell, resetAllocationRow, recomputeAllocation,
    // data
    exportJSON, importJSON, resetToSeed, wipe,
  };
})();
