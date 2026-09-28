/* Finance engine tests — pure math, no DOM, no storage.
   Uses the deterministic seed generator for a realistic multi-month dataset
   (stipend income via manual allotments) plus handcrafted datasets for the
   overspend cascade edge cases. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const finance = require("../evalue_mobile/js/finance.js");
const { generateSeed } = await import("./helpers/seed.js");

const settings = (over = {}) => ({ ...finance.DEFAULTS, ...over });

// ------------------------------------------------------------- seed-driven
test("seed generator: deterministic across calls", () => {
  const a = generateSeed(finance);
  const b = generateSeed(finance);
  assert.deepEqual(a.data, b.data);
  assert.equal(a.expected.expenseEntries, b.expected.expenseEntries);
});

test("seed generator: realistic shape (months, budgets, expenses exist)", () => {
  const { data, months, expected } = generateSeed(finance);
  assert.equal(months.length, 3);
  assert.ok(expected.expenseEntries > 40, "seed should create many expense entries");
  for (const mk of months) {
    assert.deepEqual(data.monthly_allotment[mk], expected.budgets);
    assert.equal(data.saved_section[mk], 25000);
  }
  assert.ok(expected.totalSpent > 0);
});

test("engine on seed data: every month spends within its manual budget", () => {
  const { data, currentMonth, expected } = generateSeed(finance);
  const fin = finance.compute(data, data.settings, currentMonth);
  for (const row of fin.perMonth) {
    if (!expected.monthKeys.includes(row.month)) continue;
    assert.ok(row.manual, "manual allotment should be detected");
    assert.deepEqual(row.caps, expected.budgets);
  }
  assert.ok(expected.allWithinBudget, "seed sanity: spends under budget");
  assert.equal(fin.carryDebt, 0, "no month should end in carry-forward debt");
});

test("engine on seed data: emergency fund only grows toward its cap", () => {
  const { data, currentMonth } = generateSeed(finance, { emergencyStart: 5000 });
  const fin = finance.compute(data, data.settings, currentMonth);
  assert.ok(fin.emergency <= fin.emergencyCap);
  assert.ok(fin.emergency >= 5000, "rescue-free months should not drain emergency");
});

// ------------------------------------------------- handcrafted: happy path
test("payment received funds the month of its Received Date", () => {
  const data = {
    data_by_date: {},
    earnings: { projects: [{
      id: 1, log: [{
        myShare: 10000, bonus: 0, status: "Received",
        date: "20/05/2026", receivedDate: "02/06/2026",
      }],
    }] },
  };
  const fin = finance.compute(data, {}, "06/2026");
  const jun = fin.perMonth.find((m) => m.month === "06/2026");
  assert.equal(jun.fund, 10000 * 0.20);           // Personal 20% of after-bonus
  assert.equal(jun.budgetPool, 10000 * 0.20 * 0.25);
});

test("pending payments fund nothing", () => {
  const data = {
    data_by_date: {},
    earnings: { projects: [{ id: 1, log: [{ myShare: 9000, bonus: 0, status: "Pending", date: "01/06/2026" }] }] },
  };
  const fin = finance.compute(data, {}, "06/2026");
  assert.equal(fin.current.fund, 0);
});

// ------------------------------------- overspend cascade (the core cascade)
test("buffer covers overspend before anything else", () => {
  const data = {
    data_by_date: { "05/06/2026": { Food: [{ amount: 7000, note: "" }], Travel: [], Extra: [] } },
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
  };
  const fin = finance.compute(data, {}, "06/2026");
  const cur = fin.current;
  // fund = 2000 personal → budget 500, buffer 500. Food spend 7000 vs cap 165:
  // deficit 6835 → buffer 500 → cross 335 → emergency (only 1000 in it) → 5000 carried.
  assert.equal(cur.bufferUsed, 500);
  assert.equal(cur.crossUsed, 335);
  assert.equal(cur.emerRescue, 1000);
  assert.equal(cur.uncovered, 5000);
  assert.equal(fin.emergency, 0);                // emergency drained to zero
  assert.equal(fin.carryDebt, 5000);
});

test("surplus categories chip in pro-rata before emergency", () => {
  const data = {
    data_by_date: { "05/06/2026": { Food: [{ amount: 1200, note: "" }], Travel: [], Extra: [] } },
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
  };
  const fin = finance.compute(data, {}, "06/2026");
  const cur = fin.current;
  // caps: Food 165, Travel 110, Extra 225; Food overspend 1035.
  // buffer 500 → remaining 535; surplus total 335 → all consumed cross-category.
  assert.equal(cur.bufferUsed, 500);
  assert.equal(cur.crossUsed, 335);
  assert.equal(cur.emerRescue, 200);
});

test("uncoverable overspend becomes carry-forward debt", () => {
  const data = {
    data_by_date: { "05/06/2026": { Food: [{ amount: 50000, note: "" }], Travel: [], Extra: [] } },
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
  };
  const fin = finance.compute(data, {}, "06/2026");
  assert.ok(fin.carryDebt > 0, "leftover must carry to next month");
  assert.equal(fin.current.uncovered, fin.carryDebt);
});

test("carried debt is cleared by next month's budget first", () => {
  const data = {
    data_by_date: { "05/06/2026": { Food: [{ amount: 50000, note: "" }], Travel: [], Extra: [] } },
    earnings: { projects: [{ id: 1, log: [
      { myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" },
      { myShare: 10000, bonus: 0, status: "Received", date: "01/07/2026", receivedDate: "01/07/2026" },
    ] }] },
  };
  const fin = finance.compute(data, {}, "07/2026");
  const jul = fin.perMonth.find((m) => m.month === "07/2026");
  assert.equal(jul.carryIn, fin.perMonth.find((m) => m.month === "06/2026").carryOut);
  assert.equal(jul.carryPaidByBudget, Math.min(500, jul.carryIn));
  assert.ok(jul.carryOut < jul.carryIn);
});

// --------------------------------------------- insurance + completed sweep
test("survival insurance only on the live current month after a full rescue", () => {
  // Emergency starts well-funded so the rescue fully covers the deficit
  // (insurance is only granted when `uncovered === 0`).
  const st = { emergencyStart: 20000 };
  const data = {
    data_by_date: { "05/06/2026": { Food: [{ amount: 2000, note: "" }], Travel: [], Extra: [] } },
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
  };
  // Live month: deficit 1835 → buffer 500 → cross-category 335 → emergency
  // covers the remaining 1000 fully → ₹500/category insurance is reserved.
  const live = finance.compute(data, st, "06/2026");
  assert.equal(live.current.insurance, 1500);
  assert.equal(live.current.emerRescue, 1000);
  // Same data as a COMPLETED month → no insurance, leftovers swept instead.
  const done = finance.compute({ ...data }, st, "07/2026");
  const jun = done.perMonth.find((m) => m.month === "06/2026");
  assert.equal(jun.insurance, 0);
  assert.equal(jun.completed, true);
});

test("completed months sweep unspent budget+buffer to emergency then invest", () => {
  const data = {
    data_by_date: {},
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/05/2026", receivedDate: "01/05/2026" }] }] },
  };
  const fin = finance.compute(data, {}, "06/2026");
  const may = fin.perMonth.find((m) => m.month === "05/2026");
  assert.equal(may.completed, true);
  // fund 2000 → budget 500 + buffer 500 unspent → both sweep (emergency starts at 0, cap 50k).
  assert.equal(may.leftoverToEmergency, 1000);
  assert.equal(may.leftoverToInvest, 0);
});

// ------------------------------------------------------------- misc helpers
test("month helpers round-trip", () => {
  assert.equal(finance.monthOf("31/07/2026"), "07/2026");
  assert.equal(finance.nextMonth("12/2026"), "01/2027");
  assert.equal(finance.prevMonth("01/2026"), "12/2025");
  assert.equal(finance.cmpMonth("03/2026", "02/2027"), -1);
});

test("malformed dates and negative amounts are ignored, not crash", () => {
  const data = {
    data_by_date: { "not-a-date": { Food: [{ amount: -5, note: "" }], Travel: [], Extra: [] } },
    earnings: { projects: [] },
  };
  const fin = finance.compute(data, {}, "06/2026");
  assert.equal(fin.perMonth.length, 1);          // only the current month remains
});
