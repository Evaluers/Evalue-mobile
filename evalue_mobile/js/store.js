/*
 * store.js — the phone's local data layer for Evalue.
 * ===================================================
 * Everything lives in the phone's own localStorage. Nothing is sent anywhere,
 * so the app is fully functional offline.
 *
 *   localStorage["evalue_data"] -> {
 *       data_by_date,      // expenses  (same schema as desktop Evalue.json)
 *       monthly_allotment, // budgets
 *       saved_section,     // committed monthly savings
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
 * Evalue.json. The earnings part is new and phone-side.
 */
"use strict";

const EvalueStore = (function () {
  const KEY = "evalue_data";        // AES-GCM blob "iv:ciphertext"
  const META_KEY = "evalue_meta";   // {master_salt, master_verifier, enc_salt, iterations}
  const CATS = ["Food", "Travel", "Extra"];
  const STATUSES = ["Received", "Pending", "Under Processing"];
  const TAX_RATE = 0.30, PERSONAL_RATE = 0.20, INVEST_RATE = 0.50;
  // Manual fund moves ("modular distribution"): which pools money can be pulled
  // OUT of, and where it can be placed. Every pool here is a real balance the
  // finance engine computes — see finance.js `transfers`.
  const MOVE_FROM = ["Tax", "Invest", "Emergency"];
  const MOVE_TO = ["Budget", "Food", "Travel", "Extra", "Emergency", "Invest", "Tax"];

  let _data = null;
  let _aesKey = null;                 // in memory only; forgotten on lock / close
  let _persistChain = Promise.resolve();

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
    CATS, STATUSES, TAX_RATE, PERSONAL_RATE, INVEST_RATE, MOVE_FROM, MOVE_TO,
    today, monthOf, num, round2,
    // lock / encryption
    isInitialised, isUnlocked, createMaster, unlock, lock, factoryReset,
    getData,
    addExpense, deleteExpense, deleteDay, setAllotment, setSaved,
    getMonthNotes, setMonthNote, addMonthAutoLog,
    getSettings, setSetting,
    listTransfers, addTransfer, deleteTransfer,
    // earnings
    listProjects, getProject, createProject, renameProject, deleteProject,
    addLogRow, updateLogCell, deleteLogRow,
    updateAllocationCell, resetAllocationRow, recomputeAllocation,
    // data
    exportJSON, importJSON, resetToSeed, wipe,
  };
})();
