#!/usr/bin/env node
/* Test seed generator — produces a REALISTIC full-finance dataset (stipend
   income, monthly budgets, weeks of expenses, an emergency fund) so the test
   suite exercises the app's real math end to end.

   IMPORTANT: this module is used ONLY by the test suite. Nothing here touches
   localStorage or any store; the caller injects `finance` so the tests can
   point it at the real js/finance.js. No fixture files are created on disk —
   the dataset lives only in memory and is dropped once the tests conclude
   (each test file's process exits, so nothing survives). */
"use strict";

const pad = (n) => String(n).padStart(2, "0");

/** Build a DD/MM/YYYY date. */
function dmy(day, month, year) {
  return `${pad(day)}/${pad(month)}/${year}`;
}

/**
 * Generate the seed dataset.
 * @param {object} finance  the real finance module (js/finance.js) — used only
 *                          for its date helpers so seeds always match the app.
 * @param {object} opts
 * @param {number} opts.year          year to seed (default 2026)
 * @param {number} opts.months        how many complete months to seed (default 3)
 * @param {number} opts.stipend       monthly stipend (default 25000)
 * @param {number} opts.emergencyStart opening emergency balance (default 5000)
 * @returns {{data: object, months: string[], currentMonth: string, expected: object}}
 */
function generateSeed(finance, opts = {}) {
  const year = opts.year ?? 2026;
  const monthsCount = opts.months ?? 3;
  const stipend = opts.stipend ?? 25000;
  const emergencyStart = opts.emergencyStart ?? 5000;

  const monthKeys = [];
  let m = 6, y = year;                       // seed June..August 2026 by default
  for (let i = 0; i < monthsCount; i++) {
    monthKeys.push(`${pad(m)}/${y}`);
    m++; if (m > 12) { m = 1; y++; }
  }

  const data = {
    data_by_date: {},
    monthly_allotment: {},
    saved_section: {},
    month_notes: {},
    settings: { emergencyCap: 50000, emergencyStart },
    // The freelance module is dormant — the user is on a stipend now — so no
    // projects exist and money enters via a recurring income source that lands
    // on the 1st of each seeded month.
    earnings: { projects: [], nextId: 1 },
    income_sources: [],
    income_next_id: 1,
  };

  // Monthly budget the user set manually for each seeded month (a realistic
  // split of a 25k stipend: 6k Food / 3k Travel / 5k Extra = 14k budget).
  const budgets = { Food: 6000, Travel: 3000, Extra: 5000 };

  // The stipend itself: a monthly income source landing on the 1st.
  const stipendSource = {
    id: 1,
    name: "College stipend",
    amount: stipend,
    freq: { kind: "monthly", every: 1, on: 1, weekday: 1, anchor: "" },
    active: true,
    color: "var(--good)",
    note: "test seed",
    created: dmy(1, monthKeys[0].split("/")[0], monthKeys[0].split("/")[1]),
  };
  data.income_sources.push(stipendSource);

  const rng = mulberry32(0xE6A1E);           // deterministic "randomness"
  let expenseSeq = 0;                        // per-call: entries created by THIS seed

  monthKeys.forEach((mk, mi) => {
    const [mm, yy] = mk.split("/").map(Number);
    data.monthly_allotment[mk] = { ...budgets };

    // Daily expenses across the month — heavier on weekends, a big "rent-like"
    // Extra spike mid-month, small Food items most days.
    const daysInMonth = new Date(yy, mm, 0).getDate();
    for (let day = 1; day <= daysInMonth; day++) {
      const date = dmy(day, mm, yy);
      const wd = new Date(yy, mm - 1, day).getDay();
      const weekend = wd === 0 || wd === 6;
      const entries = { Food: [], Travel: [], Extra: [] };
      let daySpent = 0;

      // ~80% of days have food spend
      if (rng() < 0.8) {
        const amt = r2(120 + rng() * (weekend ? 380 : 180));
        entries.Food.push({ amount: amt, note: weekend ? "weekend meal out" : "mess/food" });
        daySpent += amt;
      }
      // travel on ~30% of days
      if (rng() < 0.3) {
        const amt = r2(20 + rng() * 80);
        entries.Travel.push({ amount: amt, note: "metro/auto" });
        daySpent += amt;
      }
      // mid-month rent-like Extra hit
      if (day === 15) {
        const amt = 3500;
        entries.Extra.push({ amount: amt, note: "misc monthly bill" });
        daySpent += amt;
      } else if (rng() < 0.25) {
        const amt = r2(50 + rng() * 250);
        entries.Extra.push({ amount: amt, note: "misc" });
        daySpent += amt;
      }

      if (daySpent > 0) {
        data.data_by_date[date] = entries;
        expenseSeq++;
      }
    }
  });

  // Engine expectations — asserted by the test suite.
  const monthSpends = monthKeys.map((mk) => {
    let total = 0;
    for (const d of Object.keys(data.data_by_date)) {
      if (finance.monthOf(d) !== mk) continue;
      for (const c of ["Food", "Travel", "Extra"])
        for (const e of data.data_by_date[d][c]) total += e.amount;
    }
    return total;
  });
  const budgetTotal = budgets.Food + budgets.Travel + budgets.Extra;
  const expected = {
    monthKeys,
    stipend,
    budgets,
    budgetTotal,
    stipend,
    monthSpends,
    // All seeded months keep the manual caps; every month's spend should stay
    // under its budget total (≈3.9k Food+Travel + 3.5k bill + slop < 14k).
    allWithinBudget: monthSpends.every((s) => s <= budgetTotal),
    totalSpent: monthSpends.reduce((a, b) => a + b, 0),
    expenseEntries: expenseSeq,
  };

  return { data, months: monthKeys, currentMonth: monthKeys[monthKeys.length - 1], stipendSource, expected };
}

/** Deterministic PRNG so the seed is identical on every machine/CI run. */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r2 = (n) => Math.round(n * 100) / 100;

module.exports = { generateSeed, dmy };
