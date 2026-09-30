/* End-to-end store tests — the REAL js/store.js + js/crypto.js run inside a
   VM sandbox with an in-memory localStorage. AES-GCM encryption, master
   password setup/unlock, expense CRUD, export/import and reset are all
   exercised for real; everything lives only in that sandbox and is dropped
   the moment the test process exits (nothing is written to disk anywhere). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = (p) => readFileSync(join(root, "evalue_mobile", p), "utf8");

/** In-memory localStorage + sandbox holding the REAL store/crypto modules. */
function makeSandbox() {
  const bag = new Map();
  const localStorage = {
    getItem: (k) => (bag.has(k) ? bag.get(k) : null),
    setItem: (k, v) => bag.set(k, String(v)),
    removeItem: (k) => bag.delete(k),
    clear: () => bag.clear(),
  };
  const sandbox = {
    localStorage,
    console,
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    btoa: globalThis.btoa,
    atob: globalThis.atob,
    setTimeout,
    clearTimeout,
  };
  vm.createContext(sandbox);
  // Top-level consts don't attach to the sandbox global, so append an export
  // line that runs in the same script scope.
  const script = [
    src("js/crypto.js"),
    src("js/seed.js"),
    src("js/store.js"),
    "\n;globalThis.__out = { store: EvalueStore };",
  ].join("\n;\n");
  vm.runInContext(script, sandbox);
  return { sandbox, localStorage, store: sandbox.__out.store };
}

// persist writes are async (encrypt → setItem); give the chain a moment.
const flush = () => new Promise((r) => setTimeout(r, 50));

// Objects built inside the VM sandbox have a different Object.prototype, so
// deepStrictEqual fails cross-realm. Normalise through JSON before comparing.
const fromVM = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));

// ------------------------------------------------------------- lock / unlock
test("setup → add expenses → relock → unlock roundtrip keeps data", async () => {
  const { store } = makeSandbox();
  assert.equal(store.isInitialised(), false);
  await store.createMaster("correct horse battery");
  assert.ok(store.isInitialised() && store.isUnlocked());

  store.addExpense("05/06/2026", "Food", 250, "lunch");
  store.addExpense("05/06/2026", "Travel", 40, "metro");
  await flush();

  store.lock();
  assert.equal(store.isUnlocked(), false);
  assert.equal(store.getData(), null);

  assert.ok(await store.unlock("correct horse battery"));
  const day = store.getData().data_by_date["05/06/2026"];
  assert.equal(day.Food[0].amount, 250);
  assert.equal(day.Food[0].note, "lunch");
  assert.equal(day.Travel[0].amount, 40);
});

test("wrong password is rejected and reveals nothing", async () => {
  const { store } = makeSandbox();
  await store.createMaster("right-password");
  store.addExpense("01/06/2026", "Extra", 999, "secret");
  await flush();
  store.lock();

  assert.equal(await store.unlock("wrong-password"), false);
  assert.equal(store.getData(), null);
  assert.ok(await store.unlock("right-password"));
  assert.equal(store.getData().data_by_date["01/06/2026"].Extra[0].amount, 999);
});

test("data is encrypted at rest (no plaintext in localStorage)", async () => {
  const { store, localStorage } = makeSandbox();
  await store.createMaster("some master pass");
  store.addExpense("02/06/2026", "Food", 123.45, "plainly visible note");
  await flush();

  const raw = localStorage.getItem("evalue_data");
  assert.ok(raw && raw.includes(":"), "blob should be iv:ciphertext");
  assert.ok(!raw.includes("plainly visible note"), "note must not be plaintext");
  assert.ok(!raw.includes("123.45"), "amount must not be plaintext");
  const meta = JSON.parse(localStorage.getItem("evalue_meta"));
  assert.ok(meta.master_salt && meta.master_verifier && meta.enc_salt);
});

// ------------------------------------------------------------ expense CRUD
test("addExpense validation: bad dates, categories and amounts throw", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  assert.throws(() => store.addExpense("31/02/2026", "Food", 10, ""), /real date/);
  assert.throws(() => store.addExpense("5/6/2026", "Food", 10, ""), /DD\/MM\/YYYY/);
  assert.throws(() => store.addExpense("05/06/2026", "Fun", 10, ""), /Category/);
  assert.throws(() => store.addExpense("05/06/2026", "Food", 0, ""), /greater than zero/);
  assert.throws(() => store.addExpense("05/06/2026", "Food", -3, ""), /greater than zero/);
  store.addExpense("05/06/2026", "Food", 10, "  trimmed note  ");
  assert.equal(store.getData().data_by_date["05/06/2026"].Food[0].note, "trimmed note");
});

test("deleteExpense removes by index; deleteDay removes the whole date", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  store.addExpense("05/06/2026", "Food", 100, "a");
  store.addExpense("05/06/2026", "Food", 200, "b");
  store.addExpense("05/06/2026", "Extra", 50, "c");

  store.deleteExpense("05/06/2026", "Food", 0);
  let day = fromVM(store.getData().data_by_date["05/06/2026"]);
  assert.deepEqual(day.Food.map((e) => e.amount), [200]);
  assert.equal(day.Extra.length, 1);

  assert.throws(() => store.deleteExpense("05/06/2026", "Food", 5), /range/);
  assert.throws(() => store.deleteExpense("01/01/2026", "Food", 0), /no entries/);

  store.deleteDay("05/06/2026");
  assert.equal(store.getData().data_by_date["05/06/2026"], undefined);
});

// ----------------------------------------------- budgets, notes, settings
test("setAllotment validates the month format", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  assert.throws(() => store.setAllotment("06-2026", 1, 2, 3), /MM\/YYYY/);
  store.setAllotment("06/2026", 6000, 3000, 5000);
  assert.deepEqual(fromVM(store.getData().monthly_allotment["06/2026"]),
    { Food: 6000, Travel: 3000, Extra: 5000 });
});

test("month notes: manual note saved, auto-log dedupes by signature", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  store.setMonthNote("06/2026", "hello");
  assert.equal(store.getMonthNotes("06/2026").manual, "hello");
  assert.equal(store.addMonthAutoLog("06/2026", "sig-1", "line one"), true);
  assert.equal(store.addMonthAutoLog("06/2026", "sig-1", "line one"), false);
  assert.equal(store.addMonthAutoLog("06/2026", "sig-2", "line two"), true);
  assert.equal(store.getMonthNotes("06/2026").auto.length, 2);
  assert.throws(() => store.setMonthNote("junk", "x"), /MM\/YYYY/);
});

test("settings round-trip", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  store.setSetting("emergencyCap", 75000);
  assert.equal(store.getSettings().emergencyCap, 75000);
  assert.equal(store.getSettings().emergencyStart, 0); // default survives
});

// ------------------------------------------- fund transfers (pool moves)
test("transfers: validation, rounding, persistence and delete", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  assert.deepEqual(fromVM(store.listTransfers()), []);
  assert.throws(() => store.addTransfer({ date: "31/02/2026", from: "Tax", to: "Budget", amount: 10 }), /real date/);
  assert.throws(() => store.addTransfer({ date: "05/06/2026", from: "Food", to: "Budget", amount: 10 }), /Tax, Invest or Emergency/);
  assert.throws(() => store.addTransfer({ date: "05/06/2026", from: "Tax", to: "Nowhere", amount: 10 }), /where the money/);
  assert.throws(() => store.addTransfer({ date: "05/06/2026", from: "Tax", to: "Tax", amount: 10 }), /two different pools/);
  assert.throws(() => store.addTransfer({ date: "05/06/2026", from: "Tax", to: "Budget", amount: 0 }), /greater than zero/);

  const t = store.addTransfer({ date: "05/06/2026", from: "Tax", to: "Budget", amount: 1500.456, note: "  no tax due  " });
  assert.equal(t.amount, 1500.46);
  assert.equal(t.note, "no tax due");
  assert.ok(t.id >= 1);
  await flush();

  store.lock();
  assert.ok(await store.unlock("pw-123456"));
  const list = fromVM(store.listTransfers());
  assert.equal(list.length, 1);
  assert.equal(list[0].from, "Tax");
  assert.equal(list[0].to, "Budget");
  assert.equal(list[0].amount, 1500.46);

  store.deleteTransfer(t.id);
  assert.equal(fromVM(store.listTransfers()).length, 0);
});

test("transfers: import keeps the ledger, merge never duplicates a move", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  store.addTransfer({ date: "05/06/2026", from: "Invest", to: "Extra", amount: 900, note: "bill" });
  await flush();
  const json = store.exportJSON();

  store.importJSON(json, { merge: true });                 // same backup twice → still one move
  assert.equal(fromVM(store.listTransfers()).length, 1);

  const modified = JSON.parse(json);
  modified.transfers = [{ date: "01/07/2026", from: "Tax", to: "Emergency", amount: "100", note: "" }];
  store.importJSON(JSON.stringify(modified));              // replace honours the incoming ledger
  const list = fromVM(store.listTransfers());
  assert.equal(list.length, 1);
  assert.equal(list[0].to, "Emergency");
  assert.equal(list[0].amount, 100);
  assert.ok(list[0].id >= 1, "an id is backfilled for rows that arrive without one");
  assert.ok(store.getData().nextTransferId > list[0].id, "the next id can't collide with an imported row");
});

test("transfers: legacy data without a ledger normalises to an empty list", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  assert.deepEqual(fromVM(store.getData().transfers), []);
  store.wipe();
  assert.deepEqual(fromVM(store.listTransfers()), []);
  assert.equal(store.getData().nextTransferId, 1);
});

// --------------------------------------------------------- export / import
test("export → import (replace and merge) round-trips", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  store.addExpense("05/06/2026", "Food", 100, "keep");
  store.setAllotment("06/2026", 6000, 3000, 5000);
  await flush();

  const json = store.exportJSON();
  assert.ok(JSON.parse(json).data_by_date["05/06/2026"]);

  // Replace with a modified dataset (different expense + a new month).
  const modified = JSON.parse(json);
  delete modified.data_by_date["05/06/2026"];
  modified.data_by_date["01/07/2026"] = { Food: [{ amount: 777, note: "new" }], Travel: [], Extra: [] };
  store.importJSON(JSON.stringify(modified));
  assert.equal(store.getData().data_by_date["05/06/2026"], undefined);
  assert.equal(store.getData().data_by_date["01/07/2026"].Food[0].amount, 777);

  // Merge brings the old month back alongside the new one.
  store.importJSON(json, { merge: true });
  assert.equal(store.getData().data_by_date["05/06/2026"].Food[0].note, "keep");
  assert.equal(store.getData().data_by_date["01/07/2026"].Food[0].amount, 777);

  assert.throws(() => store.importJSON("not json"), /valid Evalue JSON/);
});

// ----------------------------------------------------- reset / wipe / legacy
test("resetToSeed and wipe clear data; factoryReset clears the lock", async () => {
  const { store, localStorage } = makeSandbox();
  await store.createMaster("pw-123456");
  store.addExpense("05/06/2026", "Food", 100, "");
  store.wipe();
  assert.deepEqual(fromVM(store.getData().data_by_date), {});
  store.addExpense("05/06/2026", "Food", 100, "");
  store.resetToSeed();
  assert.deepEqual(fromVM(store.getData().data_by_date), {});
  store.factoryReset();
  assert.equal(store.isInitialised(), false);
  assert.equal(localStorage.getItem("evalue_data"), null);
});

test("legacy bare-number expenses migrate to {amount, note} on import", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  store.importJSON(JSON.stringify({
    data_by_date: { "01/05/2026": { Food: [100, 200] } },  // legacy shape: bare numbers in buckets
  }));
  const day = fromVM(store.getData().data_by_date["01/05/2026"]);
  assert.deepEqual(day.Food, [{ amount: 100, note: "" }, { amount: 200, note: "" }]);
});

// ------------------------------------------------ engine cross-check (E2E)
test("store data feeds finance.compute with matching spend totals", async () => {
  const { store } = makeSandbox();
  await store.createMaster("pw-123456");
  store.addExpense("05/06/2026", "Food", 100, "");
  store.addExpense("05/06/2026", "Food", 50.5, "");
  store.addExpense("05/06/2026", "Travel", 20, "");
  store.addExpense("20/07/2026", "Extra", 300, "");
  const finance = require("../evalue_mobile/js/finance.js");
  const fin = finance.compute(store.getData(), store.getSettings(), "07/2026");
  const jun = fin.perMonth.find((m) => m.month === "06/2026");
  assert.equal(jun.spend.Food, 150.5);
  assert.equal(jun.spend.Travel, 20);
  const jul = fin.perMonth.find((m) => m.month === "07/2026");
  assert.equal(jul.spend.Extra, 300);
});
