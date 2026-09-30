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

// ------------------------------------------- manual transfers between pools
// "Modular distribution": money set aside for Tax / Invest / Emergency is not
// locked — a dated transfer can pull it into the budget (to pay bills), into one
// category, or into another pool. These tests pin the semantics down.
test("transfers: moving tax money into the budget covers the overspend and lifts the tally", () => {
  const base = {
    data_by_date: { "05/06/2026": { Food: [{ amount: 3000, note: "" }], Travel: [], Extra: [] } },
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
  };
  // Without a move only the 500 budget + 500 buffer are spendable → deep red.
  const noMove = finance.compute(base, {}, "06/2026");
  const noMoveNet = noMove.current.budgetPool + noMove.current.bufferPool - 3000;
  assert.ok(noMoveNet < 0, "without a move the tally is in the red");

  const moved = finance.compute({
    ...base,
    transfers: [{ id: 7, date: "03/06/2026", from: "Tax", to: "Budget", amount: 2000, note: "no tax due" }],
  }, {}, "06/2026");
  const cur = moved.current;
  assert.equal(cur.transferIn, 2000);
  assert.equal(cur.transferOut, 2000);
  assert.equal(cur.transfers[0].applied, 2000);
  assert.equal(cur.budgetPool, 2500);                     // 500 auto + 2000 moved in
  assert.equal(moved.taxTotal, 1000);                     // 3000 set aside − 2000 freed
  assert.equal(moved.investTotal, 5000);
  assert.equal(cur.emerRescue, 0);                        // covered without raiding emergency
  assert.equal(cur.uncovered, 0);                         // and nothing carried to next month
  assert.equal(cur.budgetPool + cur.bufferPool - 3000, 0); // the tally is honest, not negative
});

test("transfers: a move is clamped to what the source pool actually holds", () => {
  const data = {
    data_by_date: {},
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
    transfers: [{ id: 1, date: "02/06/2026", from: "Invest", to: "Budget", amount: 999999, note: "" }],
  };
  const fin = finance.compute(data, {}, "06/2026");
  assert.equal(fin.current.transfers[0].requested, 999999);
  assert.equal(fin.current.transfers[0].applied, 5000);   // the invest pot held 5000
  assert.equal(fin.investTotal, 0);
  assert.equal(fin.current.transferIn, 5000);
});

test("transfers: money moved into the emergency fund respects the cap, spilling to investment", () => {
  const data = {
    data_by_date: {},
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
    transfers: [{ id: 1, date: "02/06/2026", from: "Tax", to: "Emergency", amount: 3000, note: "" }],
  };
  const fin = finance.compute(data, { emergencyCap: 1000 }, "06/2026");
  assert.equal(fin.taxTotal, 0);
  assert.equal(fin.emergency, 1000);
  // 5000 base invest + 2000 spill from the move + 1000 monthly inflow over the full cap
  assert.equal(fin.investTotal, 8000);
});

test("transfers: a transfer-only month still shows up and carries its effect", () => {
  const data = {
    data_by_date: {},
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
    transfers: [{ id: 1, date: "10/07/2026", from: "Tax", to: "Extra", amount: 500, note: "bill" }],
  };
  const fin = finance.compute(data, {}, "07/2026");
  const jul = fin.perMonth.find((m) => m.month === "07/2026");
  assert.ok(jul, "the transfer-only month appears");
  assert.equal(jul.inCat.Extra, 500);
  assert.equal(jul.caps.Extra, 500);            // no income that month → the move IS the cap
  assert.equal(fin.taxTotal, 2500);             // 3000 set aside in June − 500 moved in July
});

test("transfers: a move cannot draw on money that hasn't accrued yet", () => {
  const data = {
    data_by_date: {},
    earnings: { projects: [{ id: 1, log: [{ myShare: 10000, bonus: 0, status: "Received", date: "01/06/2026", receivedDate: "01/06/2026" }] }] },
    transfers: [{ id: 1, date: "02/05/2026", from: "Tax", to: "Invest", amount: 5000, note: "" }],
  };
  const fin = finance.compute(data, {}, "06/2026");
  const may = fin.perMonth.find((m) => m.month === "05/2026");
  assert.equal(may.transferOut, 0);
  assert.equal(may.transfers.length, 0);        // nothing had accrued in May
  assert.equal(fin.taxTotal, 3000);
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
