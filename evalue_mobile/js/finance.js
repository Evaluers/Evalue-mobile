/*
 * finance.js — Evalue's money engine (pure, no DOM, no storage).
 * =============================================================
 * Turns earnings + spending into the monthly pools Deepaansh defined:
 *
 *   After-Bonus split:  Tax 30% · Invest 50% · Personal 20%
 *   Personal split:     Budget 25% · Buffer 25% · Emergency/Invest 50%
 *
 * Rules implemented:
 *   - Timing: month M is funded by the Personal EARNED in month M-1 (7-day lag).
 *   - Budget pool = 25% of that, split Food 33% / Travel 22% / Extra 45%.
 *   - Buffer pool = 25%; it AUTO-COVERS any per-category overspend (draws down).
 *   - Emergency 50%: tops the Emergency fund toward its cap; the part over the
 *     cap spills into Investment. A drawn-down fund refills to the cap first.
 *   - Emergency carries forward month to month.
 *   - Month-end leftovers (unspent budget + leftover buffer) for COMPLETED months
 *     go to Emergency first (toward cap), remainder to Investment.
 *
 * Same file runs in the browser (window.EvalueFinance) and in Node (require).
 */
(function (root) {
  "use strict";

  const CATS = ["Food", "Travel", "Extra"];
  const pad = (n) => String(n).padStart(2, "0");
  const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const amt = (e) => (typeof e === "number" ? e : num(e && e.amount)); // expense may be number or {amount,note}

  function monthOf(dmy) { const m = /^\d{2}\/(\d{2})\/(\d{4})$/.exec(dmy || ""); return m ? `${m[1]}/${m[2]}` : ""; }
  function prevMonth(mk) { let [m, y] = mk.split("/").map(Number); m--; if (m < 1) { m = 12; y--; } return pad(m) + "/" + y; }
  function nextMonth(mk) { let [m, y] = mk.split("/").map(Number); m++; if (m > 12) { m = 1; y++; } return pad(m) + "/" + y; }
  function cmpMonth(a, b) { const [ma, ya] = a.split("/").map(Number), [mb, yb] = b.split("/").map(Number); return ya - yb || ma - mb; }

  const DEFAULTS = {
    emergencyCap: 50000,
    emergencyStart: 0,
    splitFood: 0.33, splitTravel: 0.22, splitExtra: 0.45,
    budgetPct: 0.25, bufferPct: 0.25, emergencyPct: 0.50,
  };

  /**
   * @param {object} data       full Evalue data (data_by_date + earnings)
   * @param {object} settings   { emergencyCap, emergencyStart, split..., ...Pct }
   * @param {string} currentMonth  "MM/YYYY" — months before it are "completed"
   */
  function compute(data, settings, currentMonth) {
    settings = Object.assign({}, DEFAULTS, settings || {});
    data = data || {};
    const projects = (data.earnings && data.earnings.projects) || [];
    const dbd = data.data_by_date || {};

    // 1) Personal / Tax / Invest per RECEIVED-month — only from RECEIVED payments.
    //    A payment funds the month it LANDS in (its Received Date), e.g. work on
    //    May 23 approved Jun 2 -> June pool. If it isn't received before a month
    //    ends, it naturally falls into the month it is actually received.
    const personalM = {}, taxM = {}, investBaseM = {}, receivedM = {};
    const TAX = 0.30, PERSONAL = 0.20, INVEST = 0.50;   // after-bonus split
    for (const pr of projects) {
      for (const r of (pr.log || [])) {
        if (r.status !== "Received") continue;
        const mk = monthOf(r.receivedDate || r.date); if (!mk) continue;  // month it landed
        const afterBonus = num(r.myShare) + num(r.bonus);
        personalM[mk] = (personalM[mk] || 0) + afterBonus * PERSONAL;
        taxM[mk] = (taxM[mk] || 0) + afterBonus * TAX;
        investBaseM[mk] = (investBaseM[mk] || 0) + afterBonus * INVEST;
        receivedM[mk] = (receivedM[mk] || 0) + afterBonus;
      }
    }

    // 2) Spend per month per category
    const spendM = {};
    for (const date of Object.keys(dbd)) {
      const mk = monthOf(date); if (!mk) continue;
      spendM[mk] = spendM[mk] || { Food: 0, Travel: 0, Extra: 0 };
      for (const c of CATS) for (const e of (dbd[date][c] || [])) spendM[mk][c] += amt(e);
    }

    // 3) Build the chronological month list (received months, spend months, current)
    const set = new Set([...Object.keys(personalM), ...Object.keys(spendM)]);
    if (currentMonth) set.add(currentMonth);
    const months = [...set].filter(Boolean).sort(cmpMonth);

    // 4) Running state
    let emergency = settings.emergencyStart;
    let investTotal = 0, taxTotal = 0;
    for (const mk of Object.keys(investBaseM)) investTotal += investBaseM[mk]; // base invest accrues as earned
    for (const mk of Object.keys(taxM)) taxTotal += taxM[mk];

    const perMonth = [];
    for (const M of months) {
      const fund = personalM[M] || 0;                       // funded by THIS month's received Personal
      const autoPool = fund * settings.budgetPct;
      // manual override: if monthly_allotment[M] is set (non-zero), it replaces the auto caps
      const man = (data.monthly_allotment || {})[M];
      const manualSet = !!man && (num(man.Food) + num(man.Travel) + num(man.Extra)) > 0;
      let budgetPool, caps;
      if (manualSet) {
        caps = { Food: num(man.Food), Travel: num(man.Travel), Extra: num(man.Extra) };
        budgetPool = caps.Food + caps.Travel + caps.Extra;
      } else {
        budgetPool = autoPool;
        caps = { Food: autoPool * settings.splitFood, Travel: autoPool * settings.splitTravel, Extra: autoPool * settings.splitExtra };
      }
      const bufferPool = fund * settings.bufferPct;     // buffer/emergency stay earnings-driven
      const emerInput = fund * settings.emergencyPct;
      const spend = spendM[M] || { Food: 0, Travel: 0, Extra: 0 };

      let overspend = 0, unspent = 0;
      const remainingCap = {};
      for (const c of CATS) {
        const diff = spend[c] - caps[c];
        if (diff > 0) overspend += diff; else unspent += -diff;
        remainingCap[c] = Math.max(0, caps[c] - spend[c]);
      }
      const bufferUsed = Math.min(bufferPool, overspend);
      const bufferRemaining = bufferPool - bufferUsed;
      const uncovered = overspend - bufferUsed;                 // over budget beyond buffer

      // emergency inflow this month (refills toward cap; remainder spills to invest)
      const toEmergency = Math.max(0, Math.min(emerInput, settings.emergencyCap - emergency));
      emergency += toEmergency;
      const overflowToInvest = emerInput - toEmergency;
      investTotal += overflowToInvest;

      const completed = currentMonth ? cmpMonth(M, currentMonth) < 0 : true;
      let leftoverToEmergency = 0, leftoverToInvest = 0;
      if (completed) {
        const leftover = bufferRemaining + unspent;
        leftoverToEmergency = Math.max(0, Math.min(leftover, settings.emergencyCap - emergency));
        emergency += leftoverToEmergency;
        leftoverToInvest = leftover - leftoverToEmergency;
        investTotal += leftoverToInvest;
      }

      perMonth.push({
        month: M, fund: r2(fund), budgetPool: r2(budgetPool),
        caps: { Food: r2(caps.Food), Travel: r2(caps.Travel), Extra: r2(caps.Extra) },
        spend: { Food: r2(spend.Food), Travel: r2(spend.Travel), Extra: r2(spend.Extra) },
        remainingCap: { Food: r2(remainingCap.Food), Travel: r2(remainingCap.Travel), Extra: r2(remainingCap.Extra) },
        overspend: r2(overspend), unspent: r2(unspent),
        bufferPool: r2(bufferPool), bufferUsed: r2(bufferUsed), bufferRemaining: r2(bufferRemaining),
        uncovered: r2(uncovered), emerInput: r2(emerInput), toEmergency: r2(toEmergency),
        overflowToInvest: r2(overflowToInvest), leftoverToEmergency: r2(leftoverToEmergency),
        leftoverToInvest: r2(leftoverToInvest), emergencyAfter: r2(emergency), completed,
        manual: manualSet,
      });
    }

    const current = perMonth.find((x) => x.month === currentMonth) || null;
    return {
      perMonth, current,
      emergency: r2(emergency), emergencyCap: settings.emergencyCap,
      investTotal: r2(investTotal), taxTotal: r2(taxTotal),
      personalByMonth: personalM, receivedByMonth: receivedM,
    };
  }

  const api = { compute, monthOf, prevMonth, nextMonth, cmpMonth, DEFAULTS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.EvalueFinance = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
