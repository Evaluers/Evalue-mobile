# ci(apk): sign with one stable key so upgrades install in place

## Context

Installing a new APK over the previous one meant uninstalling first — and for
Evalue an uninstall is **total data loss**.

Android remembers the signature of an installed app and refuses to install a new
APK over it unless the signatures match. The APK was being signed with Gradle's
built-in debug key, which is generated fresh into `~/.android/debug.keystore` on
every CI runner, so **no two builds ever shared a signature** and consecutive
artifacts could not install over each other at all.

What that costs is not a nuisance but the whole dataset: `store.js` keeps
everything in an encrypted `localStorage` blob inside the WebView's private data
directory, and uninstalling the app deletes that directory. The only way to run
the next build was to erase everything first.

Fix: sign with **one key**, generated once, kept out of the repo.

## Scope & base

`ci/stable-apk-signing` → `develop`, cut from `ff555c4` (*Merge pull request #10
from Evaluers/feat/movable-pools*). A fresh branch off develop, nothing else
riding along.

| File | Δ | What |
|---|---|---|
| `scripts/gen-signing-key.sh` | new (196 lines) | One-time generator: keystore, secrets sheet, gitignored local properties, committed fingerprint |
| `android/app/expected-signer.sha256` | new | The certificate's public SHA-256 — the one signing artifact that *should* be committed |
| `android/app/build.gradle` | +124 / −3 | Stable `signingConfig` from env or properties, plus the `verifySigningKey` gate |
| `.github/workflows/ci.yml` | +89 / −0 | Restore the key from secrets, verify it, verify the APK, report the signer |
| `.gitignore` | +11 / −0 | `android/keystore.properties`, `*.p12`, `*.keystore`, `*.jks` |
| `.gitattributes` | new | Pins `*.sh` to LF — see the line-ending trap below |
| `docs/build_docs.py` | +40 / −5 | New §17.1 on the APK build & signing; §20 bullet corrected |
| `docs/Evalue_Documentation.odt` | 20,177 → 21,472 bytes | Regenerated from the above |
| `README.md` | +52 / −4 | "Signing — why upgrades keep your data"; artifact-name fix |

(`scripts/gen-signing-key.sh` is 196 lines; `git diff --numstat` on the branch.)

## What changed

### One key, generated once, never committed

```bash
bash scripts/gen-signing-key.sh
```

| Output | Where | Committed? |
|---|---|---|
| 2048-bit RSA PKCS#12 keystore, 10,000-day validity | `$HOME/.evalue-signing/evalue-release.p12` | no — outside the repo |
| the values for the GitHub secrets | `$HOME/.evalue-signing/github-secrets.txt` | no — outside the repo |
| `storeFile` / `storePassword` / `keyAlias` for local builds | `android/keystore.properties` | no — gitignored |
| the certificate's SHA-256 fingerprint | `android/app/expected-signer.sha256` | **yes** |

The generator refuses to overwrite an existing key unless `--force`, and says
what that would cost. It picks a random password unless one is supplied, and it
never echoes a secret. `KEYTOOL` is overridable so a JDK outside `PATH` works.

**A bug it had, caught while testing it:** the local properties file was written
with an MSYS path (`/c/Users/…/evalue-release.p12`). Gradle is a JVM process and
resolves that as `C:\c\Users\…`, so the file would not have existed, the signing
config would have been skipped, and local Windows builds would have **silently**
shipped throwaway-signed APKs — precisely the failure this change exists to
remove, hidden behind a build that still looks green. It now writes the
`cygpath -m` form when `cygpath` is available.

**And a second trap it had, this one about line endings.** Git warned that the
new script's LF endings would be rewritten to CRLF on the next checkout
(`core.autocrlf=true` in this repo). A shell script with CRLF line endings fails
outright — `$'\r': command not found`, `pipefail\r: invalid option name` — and
Windows is exactly where `scripts/*.sh` gets run, since that is where keytool and
the Android toolchain live. A one-rule `.gitattributes` (`*.sh text eol=lf`) now
pins shell scripts to LF, so the generator survives being checked out on the
machine it was written for.

### The build proves it is using the right key

`android/app/build.gradle` takes the key from `EVALUE_KEYSTORE_PATH` /
`EVALUE_KEYSTORE_PASSWORD` / `EVALUE_KEY_ALIAS`, falling back to
`android/keystore.properties`, and declares the `stable` signing config **only
when the key is actually usable** — a referenced config with no `storeFile` fails
the build, and declaring one just to leave it broken is how the throwaway-key
problem creeps back in. It is applied to `debug` (the artifact CI publishes) and
to `release`; `debuggable` stays `true`, which is what keeps MainActivity's boot
stamp and logcat useful.

The new `verifySigningKey` task loads the keystore
(`KeyStore.getInstance(File, char[])`, which auto-detects PKCS#12 vs JKS),
SHA-256s the certificate and **fails** if it differs from the committed
fingerprint. It warns — rather than fails — when there is no key or no expected
file, because a fresh clone must still build. It is wired through
`tasks.matching { it.name.startsWith('assemble') }`, so it cannot be skipped by
forgetting to call it, and CI calls it by name so the log states plainly which
mode the build is in.

### CI supplies the key and checks the artifact

`apk` now runs: restore key → `gradle verifySigningKey` → `gradle assembleDebug`
→ APK content checks (unchanged) → **APK signature check** → stamp → upload.

- The key is decoded from `EVALUE_KEYSTORE_BASE64` into `$RUNNER_TEMP`, i.e.
  outside the workspace, so no path glob can sweep it into the uploaded artifact.
- With no secret (a fork's PR, or before setup) the build still succeeds, but the
  log warns and the run summary says the APK cannot upgrade in place — rather
  than blocking contributors or first-time setup with a red build.
- The signature check reads the **finished APK** back with `apksigner
  --print-certs` and compares the signer's SHA-256 with the committed
  fingerprint. The keystore check proves the *key*; this proves the *artifact*. A
  mis-wired `signingConfig` would leave the first passing and the second failing.
- The run summary gained a `signing` row naming the fingerprint.

## Verification

Nothing below is taken from a build log.

**The committed fingerprint, three independent ways** —
`f511a13f0c6f434098ad357618a11ac4969570e5191cc07d5e04eea37bbbd4d6`:

| Method | Result |
|---|---|
| `sha256sum` of the exported DER certificate — byte-for-byte what Gradle hashes | matches ✓ |
| `openssl x509 -fingerprint -sha256` on the exported PEM | matches ✓ |
| `keytool -list -v`, i.e. the value the generator itself parses | matches ✓ |

**The gate itself, actually executed.** There is no Gradle on this machine, so
the `verifySigningKey` algorithm was replicated line-for-line in Java (JDK 17)
and run against the real keystore — same `KeyStore.getInstance(File, char[])`,
same `getCertificate(alias)`, same `SHA-256(cert.getEncoded())`, same
comment-stripping parse of the expected file:

| Case | Result |
|---|---|
| real keystore vs the committed fingerprint | `MATCH`, exit 0 |
| expected file rewritten to all zeros | `MISMATCH`, exit 1 |
| correct keystore, wrong alias | `MISMATCH (alias 'not-my-alias' not found)`, exit 1 |

The two negative cases are the point: a check that cannot fail is not a check.

**The workflow.** Parsed with PyYAML, then every `run:` block extracted and
passed through `bash -n` (7/7 clean) — valid YAML does not imply valid shell.

**Suite:** `npm test` → 39/39. No `evalue_mobile/` file changed, so `sw.js`'s
`CACHE_VERSION` stays at v31 deliberately.

**Not verified, and recorded as such:** an actual `assembleDebug` + `apksigner`
run. No Android SDK and no Gradle exist on the machine this was written on, so
the next CI push is the first place those can run.

## Follow-ups

- An `install-and-verify` smoke test on a headless emulator that installs build N
  and then build N+1 *without* uninstalling — the only test that truly proves
  upgrade-in-place, and the one thing this change cannot check locally.
- Fail (not warn) on `push` once the secrets exist, so a misconfigured repo can
  never publish an un-upgradable artifact.
- A signed **release** APK on tags: the `release` build type already picks the
  stable key up.

## Before this is usable

The two repository secrets must be added once, from the sheet the generator
writes, and the keystore backed up:

```bash
sed -n '2p' ~/.evalue-signing/github-secrets.txt | gh secret set EVALUE_KEYSTORE_BASE64
sed -n '5p' ~/.evalue-signing/github-secrets.txt | gh secret set EVALUE_KEYSTORE_PASSWORD
# or paste the values at Settings → Secrets and variables → Actions
```

Then expect exactly one more uninstall — the APK on the phone was signed with a
throwaway key. Data → Export, uninstall, install the next build, Import. Every
upgrade after that installs in place and keeps the data.
