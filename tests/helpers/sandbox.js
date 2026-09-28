/* Shared test sandbox: runs the REAL js/store.js + js/crypto.js inside a VM
   context with an in-memory localStorage. Used by both store tests (persistence
   behaviour) and finance tests (income sources feeding the engine). */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (p) => readFileSync(join(root, "evalue_mobile", p), "utf8");

/** In-memory localStorage + sandbox holding the REAL store/crypto modules. */
export function makeSandbox() {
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
export const flush = () => new Promise((r) => setTimeout(r, 50));

// Objects built inside the VM sandbox have a different Object.prototype, so
// deepStrictEqual fails cross-realm. Normalise through JSON before comparing.
export const fromVM = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
