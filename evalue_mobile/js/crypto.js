/*
 * crypto.js — the lock/encryption core for Evalue (adapted from the Vault app).
 * ===========================================================================
 * PBKDF2-HMAC-SHA256 for key derivation + AES-GCM for encryption at rest, all
 * via the browser's Web Crypto. The master password is never stored — only a
 * one-way verifier. The AES key is derived from the master password with its
 * OWN salt, so the verifier can never be used to decrypt the data.
 *
 * Requires a secure context (https or localhost) for Web Crypto — which the
 * installed PWA (https) and local testing (localhost) both provide.
 */
"use strict";

const EvalueCrypto = (function () {
  const enc = new TextEncoder();
  const ITERATIONS = 200000;

  function subtleOrThrow() {
    const s = globalThis.crypto && globalThis.crypto.subtle;
    if (!s) throw new Error("Encryption needs a secure context (https or localhost).");
    return s;
  }

  async function pbkdf2(secret, saltBytes, iterations, dklen) {
    const s = subtleOrThrow();
    const km = await s.importKey("raw", enc.encode(secret), { name: "PBKDF2" }, false, ["deriveBits"]);
    const bits = await s.deriveBits(
      { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" }, km, dklen * 8);
    return new Uint8Array(bits);
  }

  // ---- hex / base64 helpers ----
  function bytesToHex(b) { return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join(""); }
  function hexToBytes(h) { const o = new Uint8Array(h.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); return o; }
  function b64(bytes) { let s = ""; for (const x of bytes) s += String.fromCharCode(x); return btoa(s); }
  function unb64(str) { const s = atob(str); const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; }

  function randomBytes(n) { return globalThis.crypto.getRandomValues(new Uint8Array(n)); }

  // ---- master password (one-way verifier) ----
  async function hashMaster(master, saltBytes, iterations) { return pbkdf2(master, saltBytes, iterations, 32); }
  async function verifyMaster(master, saltBytes, iterations, expectedBytes) {
    const cand = await hashMaster(master, saltBytes, iterations);
    if (cand.length !== expectedBytes.length) return false;
    let diff = 0;
    for (let i = 0; i < cand.length; i++) diff |= cand[i] ^ expectedBytes[i];
    return diff === 0;     // constant-time-ish
  }

  // ---- AES-GCM at rest (key derived with a separate salt from the verifier) ----
  async function deriveAesKey(master, encSaltBytes, iterations) {
    const s = subtleOrThrow();
    const raw = await pbkdf2(master, encSaltBytes, iterations, 32);
    return s.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }
  async function encryptJSON(aesKey, obj) {
    const s = subtleOrThrow();
    const iv = randomBytes(12);
    const ct = new Uint8Array(await s.encrypt({ name: "AES-GCM", iv }, aesKey, enc.encode(JSON.stringify(obj))));
    return b64(iv) + ":" + b64(ct);
  }
  async function decryptJSON(aesKey, blob) {
    const s = subtleOrThrow();
    const [ivPart, ctPart] = blob.split(":");
    const pt = await s.decrypt({ name: "AES-GCM", iv: unb64(ivPart) }, aesKey, unb64(ctPart));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  return {
    ITERATIONS,
    hashMaster, verifyMaster,
    deriveAesKey, encryptJSON, decryptJSON,
    randomBytes, bytesToHex, hexToBytes, b64, unb64,
    hasSubtle: () => !!(globalThis.crypto && globalThis.crypto.subtle),
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = EvalueCrypto;
