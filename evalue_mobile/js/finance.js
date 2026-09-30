/*
 * finance.js — Evalue's money engine (pure, no DOM, no storage).
 * =============================================================
 * Turns earnings + spending into the monthly pools Deepaansh defined:
 *
 *   After-Bonus split:  Tax 30% · Invest 50% · Personal 20%
 *   Personal split:     Budget 25% · Buffer 25% · Emergency/Invest 50%
 *
 * Rules implemented:
 *   - Timing: a payment funds the month of its Received Date (no shift).
 *   - Budget pool = 25% of the received Personal, split Food 33% / Travel 22% /
 *     Extra 45% — these are the per-category caps.
 *   - Overspend cascade (a category spent over its cap is covered IN ORDER):
 *       1. Buffer pool (25%) draws down to cover it.
 *       2. Cross-category: the OTHER categories' unspent budget chips in, each
 *          pro-rata to its own leftover (the "ratio" rebalancing).
 *       3. Emergency fund is tapped to zero any remainder; on the LIVE current
 *          month it ALSO reserves a ₹500/category survival allowance (one rescue
 *          per month). Emergency drains to 0 if it must.
 *       4. Anything STILL uncovered becomes debt that carries to next month —
 *          paid first from next month's budget pool, then its buffer.
 *   - Emergency 50%: tops the Emergency fund toward its cap; the part over the
 *     cap spills into Investment. A drawn-down fund refills to the cap first.
 *   - Emergency carries forward month to month.
 *   - Month-end leftovers (unspent budget + leftover buffer, incl. unspent
 *     insurance) for COMPLETED months go to Emergency first (toward cap),
 *     remainder to Investment.
 *   - MANUAL TRANSFERS (data.transfers) move money between the pools: out of
 *     Tax / Invest / Emergency and into the budget (or one category), another
 *     pool, or the emergency fund. They are dated, so they apply to the month
 *     of their date; a move can never exceed what its source holds at that
 *     point, and anything moved into the budget raises that month's caps —
 *     which is how "I used the investment money to pay bills" keeps the net
 *     position honest instead of negative.
 *
 * Same file runs in the browser (window.EvalueFinance) and in Node (require).
 */
(function (root) {
  "use strict";

  const CATS = ["Food", "Travel", "Extra"];
  const MOVE_FROM = ["Tax", "Invest", "Emergency"];   // pools a manual transfer can draw on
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
    insurancePerCat: 500,   // survival allowance per category when emergency rescues the live month
  };

  /**
   * @param {object} data       full Evalue data (data_by_date + earnings)
   * @param {object} settings   { emergencyCap, emergencyStart, split..., ...Pct }
   * @param {string} currentMonth  "MM/YYYY" — months before it are "completed"
   * @param {object} [store]    optional store handle (listIncomes/incomesBetween)
   *                            — when present, recurring income sources fund months
   */
  function compute(data, settings, currentMonth, store) {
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

    // 2b) Recurring income sources: resolve every active source into concrete
    //     landings and treat them as the month's income fund. This is how a
    //     stipend/salary feeds the pools — projects are additive on top.
    const incomeM = {};                       // "MM/YYYY" -> [{id,name,amount,date}]
    if (store && typeof store.listIncomes === "function") {
      const horizon = Object.keys(spendM).concat(Object.keys(personalM));
      let maxMk = currentMonth || "";
      for (const mk of horizon) if (cmpMonth(mk, maxMk) > 0) maxMk = mk;
      // resolve income up to the LAST DAY of the furthest month in play
      let endDMY = "";
      if (maxMk) {
        const [mm, yy] = maxMk.split("/").map(Number);
        endDMY = `${String(new Date(yy, mm, 0).getDate()).padStart(2, "0")}/${pad(mm)}/${yy}`;
      }
      for (const s of store.listIncomes()) {
        for (const hit of store.incomesBetween(s, "", endDMY)) {
          const mk = monthOf(hit.date); if (!mk) continue;
          (incomeM[mk] = incomeM[mk] || []).push({ id: s.id, name: s.name, amount: hit.amount, date: hit.date });
        }
      }
    }

    // 2c) Manual transfers, grouped by the month of their date so a snapshot
    //     sees only the moves that had happened by then.
    const transfersM = {};
    for (const tf of (Array.isArray(data.transfers) ? data.transfers : [])) {
      const mk = monthOf(tf && tf.date); if (!mk) continue;
      (transfersM[mk] = transfersM[mk] || []).push(tf);
    }

    // 3) Build the chronological month list (received, spend, transfer and current months)
    const set = new Set([...Object.keys(personalM), ...Object.keys(spendM), ...Object.keys(transfersM)]);
    if (currentMonth) set.add(currentMonth);
    const months = [...set].filter(Boolean).sort(cmpMonth);

    // 4) Running state (carried chronologically across months). Base tax/invest
    //    now accrue INSIDE the loop, so a month's transfers can only draw on what
    //    has actually accrued by that month.
    let emergency = settings.emergencyStart;
    let investTotal = 0, taxTotal = 0, carryDebt = 0;  // carryDebt = uncovered overspend owed forward

    const INSURANCE = num(settings.insurancePerCat);

    const perMonth = [];
    for (const M of months) {
      // this month's base tax/invest land first, so money earned this month is
      // already movable by a transfer dated in the same month
      taxTotal += taxM[M] || 0;
      investTotal += investBaseM[M] || 0;

      // ---- MANUAL TRANSFERS dated in this month (applied as the month opens) ----
      // out of Tax/Invest/Emergency -> budget, a single category, or another pool.
      // A move is clamped to what the source pool holds at this point.
      let inBudget = 0;                                     // straight into the month's budget pool
      const inCat = { Food: 0, Travel: 0, Extra: 0 };        // straight into one category's cap
      let transferIn = 0, transferOut = 0;
      const appliedTransfers = [];
      for (const tf of (transfersM[M] || [])) {
        if (!tf || MOVE_FROM.indexOf(tf.from) === -1 || tf.from === tf.to) continue;
        const want = num(tf.amount);
        if (!(want > 0)) continue;
        let moved = want;
        if (tf.from === "Tax") moved = Math.min(moved, taxTotal);
        else if (tf.from === "Invest") moved = Math.min(moved, investTotal);
        else moved = Math.min(moved, emergency);
        if (!(moved > 0)) continue;                          // nothing in the source -> nothing to move
        if (tf.from === "Tax") taxTotal -= moved;
        else if (tf.from === "Invest") investTotal -= moved;
        else emergency -= moved;
        transferOut += moved;

        if (tf.to === "Tax") taxTotal += moved;
        else if (tf.to === "Invest") investTotal += moved;
        else if (tf.to === "Emergency") {
          const room = Math.max(0, settings.emergencyCap - emergency);
          const toEmer = Math.min(moved, room);
          emergency += toEmer;
          investTotal += moved - toEmer;                     // over the cap spills to invest
        } else if (tf.to === "Budget") inBudget += moved;
        else if (CATS.indexOf(tf.to) !== -1) inCat[tf.to] += moved;
        transferIn += moved;

        appliedTransfers.push({
          id: tf.id, date: tf.date, from: tf.from, to: tf.to,
          requested: r2(want), applied: r2(moved), note: tf.note || "",
        });
      }

      const incomeEntries = incomeM[M] || [];
      const incomeTotal = incomeEntries.reduce((s, e) => s + e.amount, 0);
      const fund = (personalM[M] || 0) + incomeTotal;      // sources + freelance Personal
      const autoPool = fund * settings.budgetPct + inBudget; // moved-in money joins this month's budget
      // manual override: if monthly_allotment[M] is set (non-zero), it replaces the auto caps
      const man = (data.monthly_allotment || {})[M];
      const manualSet = !!man && (num(man.Food) + num(man.Travel) + num(man.Extra)) > 0;

      // ---- carry-over debt from prior months: paid by THIS month's budget, then buffer,
      //      then (after this month's inflow) the emergency fund ----
      const carryIn = carryDebt;
      let caps, budgetPool, carryPaidByBudget = 0;
      if (manualSet) {
        // manual caps are user-fixed, so debt comes out of buffer/emergency (below), not the caps
        caps = { Food: num(man.Food), Travel: num(man.Travel), Extra: num(man.Extra) };
        const base = caps.Food + caps.Travel + caps.Extra;
        // moved-in money enlarges the override pro-rata (evenly when it's all zero)
        for (const c of CATS) caps[c] += base > 0 ? inBudget * (caps[c] / base) : inBudget / CATS.length;
        budgetPool = caps.Food + caps.Travel + caps.Extra;
      } else {
        carryPaidByBudget = Math.min(autoPool, carryDebt);
        carryDebt -= carryPaidByBudget;
        budgetPool = autoPool - carryPaidByBudget;      // debt eats into this month's budget first
        caps = { Food: budgetPool * settings.splitFood, Travel: budgetPool * settings.splitTravel, Extra: budgetPool * settings.splitExtra };
      }
      // money moved straight into a category raises that cap (and the month's pool)
      for (const c of CATS) { caps[c] += inCat[c]; budgetPool += inCat[c]; }
      const bufferPoolRaw = fund * settings.bufferPct;
      const carryPaidByBuffer = Math.min(bufferPoolRaw, carryDebt);
      carryDebt -= carryPaidByBuffer;
      const bufferPool = bufferPoolRaw - carryPaidByBuffer;  // what's left of the buffer after clearing old debt

      // emergency inflow this month (refills toward cap; remainder spills to invest)
      const emerInput = fund * settings.emergencyPct;
      const toEmergency = Math.max(0, Math.min(emerInput, settings.emergencyCap - emergency));
      emergency += toEmergency;
      const overflowToInvest = emerInput - toEmergency;
      investTotal += overflowToInvest;

      // any debt still unpaid after budget + buffer comes out of the (topped-up) emergency fund
      const carryPaidByEmergency = Math.min(emergency, carryDebt);
      emergency -= carryPaidByEmergency;
      carryDebt -= carryPaidByEmergency;
      const carryUnpaid = carryDebt;                          // prior debt that STILL couldn't be cleared

      // ---- this month's spend vs caps ----
      const spend = spendM[M] || { Food: 0, Travel: 0, Extra: 0 };
      const over = { Food: 0, Travel: 0, Extra: 0 }, surplus = { Food: 0, Travel: 0, Extra: 0 };
      const remainingCap = {};
      let totalDeficit = 0, totalSurplus = 0;
      for (const c of CATS) {
        const diff = caps[c] - spend[c];                     // +ve = under cap, -ve = over cap
        if (diff < 0) { over[c] = -diff; totalDeficit += over[c]; }
        else { surplus[c] = diff; totalSurplus += diff; }
        remainingCap[c] = Math.max(0, diff);
      }

      // 1) buffer auto-covers the overspend
      const bufferUsed = Math.min(bufferPool, totalDeficit);
      const bufferRemaining = bufferPool - bufferUsed;
      const remDef1 = totalDeficit - bufferUsed;

      // 2) cross-category: surplus categories chip in, each pro-rata to its own leftover
      const crossUsed = Math.min(totalSurplus, remDef1);
      const crossFrom = { Food: 0, Travel: 0, Extra: 0 };
      if (crossUsed > 0 && totalSurplus > 0)
        for (const c of CATS) crossFrom[c] = surplus[c] / totalSurplus * crossUsed;
      const surplusRemaining = totalSurplus - crossUsed;
      const remDef2 = remDef1 - crossUsed;

      // 3) emergency rescue: only reached when the buffer AND the other categories
      //    were ALL exhausted and a deficit still remains (drains emergency to 0 if needed)
      const needEmergency = remDef2 > 0;
      const emerRescue = Math.min(emergency, remDef2);
      emergency -= emerRescue;
      const uncovered = remDef2 - emerRescue;                 // truly uncovered -> becomes carry-forward debt

      // 4) survival insurance: ONLY when emergency had to be tapped (all caps + buffer gone),
      //    on the LIVE current month, one rescue, and only if the deficit ended fully covered
      const isCurrent = currentMonth && M === currentMonth;
      const rescueTriggered = remDef1 > 0;                    // buffer alone wasn't enough -> cascade kicked in
      let insurance = 0;
      if (isCurrent && needEmergency && uncovered === 0 && INSURANCE > 0) {
        insurance = Math.min(emergency, INSURANCE * CATS.length);
        emergency -= insurance;
      }

      // 5) roll forward: prior debt we still couldn't clear + this month's uncovered overspend
      carryDebt = carryUnpaid + uncovered;
      const carryOut = carryDebt;

      // 6) completed months: sweep leftover budget + buffer -> emergency (to cap) then invest
      const completed = currentMonth ? cmpMonth(M, currentMonth) < 0 : true;
      let leftoverToEmergency = 0, leftoverToInvest = 0;
      if (completed) {
        const leftover = bufferRemaining + surplusRemaining;
        leftoverToEmergency = Math.max(0, Math.min(leftover, settings.emergencyCap - emergency));
        emergency += leftoverToEmergency;
        leftoverToInvest = leftover - leftoverToEmergency;
        investTotal += leftoverToInvest;
      }

      perMonth.push({
        month: M, fund: r2(fund), budgetPool: r2(budgetPool),
        incomeTotal: r2(incomeTotal), income: incomeEntries,
        caps: { Food: r2(caps.Food), Travel: r2(caps.Travel), Extra: r2(caps.Extra) },
        spend: { Food: r2(spend.Food), Travel: r2(spend.Travel), Extra: r2(spend.Extra) },
        over: { Food: r2(over.Food), Travel: r2(over.Travel), Extra: r2(over.Extra) },
        surplus: { Food: r2(surplus.Food), Travel: r2(surplus.Travel), Extra: r2(surplus.Extra) },
        remainingCap: { Food: r2(remainingCap.Food), Travel: r2(remainingCap.Travel), Extra: r2(remainingCap.Extra) },
        overspend: r2(totalDeficit), unspent: r2(totalSurplus),
        bufferPool: r2(bufferPool), bufferUsed: r2(bufferUsed), bufferRemaining: r2(bufferRemaining),
        crossUsed: r2(crossUsed),
        crossFrom: { Food: r2(crossFrom.Food), Travel: r2(crossFrom.Travel), Extra: r2(crossFrom.Extra) },
        surplusRemaining: r2(surplusRemaining),
        emerRescue: r2(emerRescue), insurance: r2(insurance), insurancePerCat: r2(insurance / CATS.length),
        uncovered: r2(uncovered),
        carryIn: r2(carryIn), carryPaidByBudget: r2(carryPaidByBudget),
        carryPaidByBuffer: r2(carryPaidByBuffer), carryPaidByEmergency: r2(carryPaidByEmergency),
        carryOut: r2(carryOut),
        rescueTriggered, emergencyTapped: (emerRescue > 0 || insurance > 0),
        emerInput: r2(emerInput), toEmergency: r2(toEmergency),
        overflowToInvest: r2(overflowToInvest), leftoverToEmergency: r2(leftoverToEmergency),
        leftoverToInvest: r2(leftoverToInvest), emergencyAfter: r2(emergency), completed,
        manual: manualSet,
        transferIn: r2(transferIn), transferOut: r2(transferOut),
        inBudget: r2(inBudget), inCat: { Food: r2(inCat.Food), Travel: r2(inCat.Travel), Extra: r2(inCat.Extra) },
        transfers: appliedTransfers,
      });
    }

    const current = perMonth.find((x) => x.month === currentMonth) || null;
    return {
      perMonth, current,
      emergency: r2(emergency), emergencyCap: settings.emergencyCap,
      investTotal: r2(investTotal), taxTotal: r2(taxTotal),
      carryDebt: r2(carryDebt),
      personalByMonth: personalM, receivedByMonth: receivedM,
      incomeByMonth: incomeM,
    };
  }

  const api = { compute, monthOf, prevMonth, nextMonth, cmpMonth, DEFAULTS, MOVE_FROM };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.EvalueFinance = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
