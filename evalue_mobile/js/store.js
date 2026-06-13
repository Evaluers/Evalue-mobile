/*
 * store.js — the phone's local data layer for Evalue.
 * ===================================================
 * Everything lives in the phone's own localStorage. Nothing is sent anywhere,
 * so the app is fully functional offline.
 *
 *   localStorage["evalue_data"] -> {
 *       data_by_date:     { "DD/MM/YYYY": { Food:[...], Travel:[...], Extra:[...] } },
 *       monthly_allotment:{ "MM/YYYY":   { Food, Travel, Extra } },
 *       saved_section:    { "MM/YYYY": number }
 *   }
 *
 * This is the EXACT same shape as the desktop Evalue.json, so Export/Import is a
 * 1:1 swap with the PC app — copy the file across and they stay compatible.
 */
"use strict";

const EvalueStore = (function () {
  const KEY = "evalue_data";
  const CATS = ["Food", "Travel", "Extra"];

  let _data = null; // in-memory mirror of localStorage

  // ---- bootstrap: load from localStorage, else seed from the bundled snapshot ----
  function init() {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      try {
        _data = _normalise(JSON.parse(raw));
        return _data;
      } catch (e) {
        console.warn("Corrupt local data — reseeding.", e);
      }
    }
    // first run (or corruption): seed with the bundled snapshot if present
    const seed = (typeof EVALUE_SEED !== "undefined") ? EVALUE_SEED : null;
    _data = _normalise(seed || { data_by_date: {}, monthly_allotment: {}, saved_section: {} });
    _persist();
    return _data;
  }

  function _normalise(d) {
    d = d || {};
    d.data_by_date = d.data_by_date || {};
    d.monthly_allotment = d.monthly_allotment || {};
    d.saved_section = d.saved_section || {};
    // make sure every day has all three category arrays
    for (const date of Object.keys(d.data_by_date)) {
      const day = d.data_by_date[date] || {};
      for (const c of CATS) if (!Array.isArray(day[c])) day[c] = [];
      d.data_by_date[date] = day;
    }
    return d;
  }

  function _persist() {
    localStorage.setItem(KEY, JSON.stringify(_data));
  }

  function getData() {
    if (!_data) init();
    return _data;
  }

  // ---- validation helpers ----
  function _validDate(s) {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(s || "")) return false;
    const [d, m, y] = s.split("/").map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  // ---- writes (mirror the desktop CLI's behaviour) ----
  function addExpense(date, category, amount) {
    if (!_validDate(date)) throw new Error("Date must be DD/MM/YYYY and a real date.");
    if (!CATS.includes(category)) throw new Error("Category must be Food, Travel or Extra.");
    amount = Number(amount);
    if (!(amount > 0)) throw new Error("Amount must be greater than zero.");
    const day = _data.data_by_date[date] || { Food: [], Travel: [], Extra: [] };
    for (const c of CATS) if (!Array.isArray(day[c])) day[c] = [];
    day[category].push(amount);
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

  // ---- export / import (1:1 with desktop Evalue.json) ----
  function exportJSON() {
    return JSON.stringify(getData(), null, 2);
  }

  // replace = overwrite everything (use when loading the PC's file).
  function importJSON(text, { merge = false } = {}) {
    let incoming;
    try {
      incoming = _normalise(JSON.parse(text));
    } catch (e) {
      throw new Error("That doesn't look like valid Evalue JSON.");
    }
    if (!merge) {
      _data = incoming;
    } else {
      // merge: incoming days/months win on conflict
      Object.assign(_data.data_by_date, incoming.data_by_date);
      Object.assign(_data.monthly_allotment, incoming.monthly_allotment);
      Object.assign(_data.saved_section, incoming.saved_section);
    }
    _persist();
    return _data;
  }

  function resetToSeed() {
    const seed = (typeof EVALUE_SEED !== "undefined") ? EVALUE_SEED : { data_by_date: {}, monthly_allotment: {}, saved_section: {} };
    _data = _normalise(JSON.parse(JSON.stringify(seed)));
    _persist();
    return _data;
  }

  function wipe() {
    localStorage.removeItem(KEY);
    _data = _normalise({});
    _persist();
    return _data;
  }

  return {
    CATS,
    init, getData,
    addExpense, deleteExpense, setAllotment, setSaved,
    exportJSON, importJSON, resetToSeed, wipe,
  };
})();
