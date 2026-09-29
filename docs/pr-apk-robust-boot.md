# fix(apk): make the WebView find its own bundle and show a real launcher icon

## Context

Testing the standalone APK on a device surfaced two blockers:

- the app **didn't boot** — Android's blank "web page can't be loaded" screen;
- the launcher showed **Android's default icon** instead of the Evalue mark.

Both are APK-wrapper build problems. The web app itself is fine and untouched by
this PR.

A first attempt on `fix/apk-boot-and-icons` (`22ba9ea`) fixed both underlying
causes — the entry-page URL and the malformed launcher PNGs — but the symptoms
persisted on the device. That turned out to be a third, separate problem: the
installed file was the **pre-fix build**, and nothing anywhere could say so.
Every branch uploads an identically named `Evalue-debug-apk` artifact, and the
app displays no version information.

So this PR is the original fix **plus** the changes that make a failure like this
state its own name instead of costing another round trip through CI and a phone.
It supersedes `fix/apk-boot-and-icons`, which it was branched from and which can
be deleted once this merges.

## Root causes & fixes

### 1. The entry page pointed at a path that cannot exist

`app/build.gradle` maps the `evalue_mobile/` folder's **contents** onto the
asset root:

```gradle
assets.srcDirs = [file('../../evalue_mobile')]   // contents → assets/ root
```

so `evalue_mobile/index.html` is packaged as `assets/index.html`. `MainActivity`
loaded `file:///android_asset/evalue/index.html` — a path no build has ever
produced.

The mistake was self-consistent: the comments in `build.gradle` *and* next to
`loadUrl` both described the wrong layout, which is exactly why it read as
correct in review.

**Fix:** `resolveEntryPath()` probes the asset tree at startup
(`index.html` → `evalue/index.html` → `www/index.html` → one level down for any
`index.html`) and loads whichever exists, logging the asset root. A mapping
mismatch now degrades to "still boots" instead of a blank screen, so this cannot
break the same way twice.

### 2. Every launcher PNG was a malformed file

The icon generator allocated each PNG chunk 4 bytes too long —
`Buffer.alloc(body.length + 12)` where `body` already includes the 4-byte type
tag, so the correct size is `body.length + 8`. Every chunk therefore carried 4
trailing zero bytes.

PNG readers advance by `12 + length`, so the 4 extra bytes after `IHDR` made the
reader land 4 bytes early and read the junk as a zero length, then read the next
length field as a chunk *type*. The desync is visible in the committed files:
walking `mipmap-mdpi/ic_launcher.png` on `develop` shows `IHDR` followed by
`00 00 00 00` parsed as a length and `00 00 00 A9` (= 169, precisely the `IDAT`
data length) parsed as a type. No chunk after `IHDR` ever reads correctly, every
CRC fails, and the stream looks truncated.

**Fix:**

- Correct chunk writer (`+ 8`) and a proper RGBA row stride — done in `22ba9ea`.
- **New here:** adaptive-icon foregrounds are now generated at their native
  **108dp** size (108/162/216/324/432 px). They were being emitted on the legacy
  **48dp** grid, which Android silently stretched 2.25× — it "worked", so nothing
  failed loudly. The mark is also positioned inside the central 72dp safe zone
  so no launcher mask clips it.
- `android:roundIcon` is now declared; `ic_launcher_round` existed but was
  unreferenced.

### 3. The failure was structurally undiagnosable

Three independent choices meant the only available debugging strategy was
guessing:

| Blindfold | Fix |
|---|---|
| `onReceivedError` was a deliberate **no-op** ("offline app, nothing to recover into") | Main-frame load failures now report the failing URL and reason to logcat and a toast. Sub-resource noise (service-worker registration, manifest fetch) stays silent, which was the original intent. |
| The app showed **no version information** | A one-shot boot stamp on debug builds: `Evalue <versionName> (<versionCode>) · <entryPath>`. Gated on `FLAG_DEBUGGABLE`, so a release APK never sees it. |
| Every branch uploaded an identically named `Evalue-debug-apk` artifact | Artifacts and APK files are named `Evalue-<version>-<shortSHA>`, with branch/version/commit written to the run's step summary. |

### 4. Nothing verified the APK before it reached a phone

CI now **fails the build** unless the produced APK actually contains
`assets/index.html` (or `assets/evalue/index.html`), `assets/js/app.js`, the
adaptive launcher icon, and a density-specific launcher icon, printing the asset
listing to the log. The original bug would have been caught in CI rather than on
a device.

### Correction to `docs/pr-fix-apk-boot.md`

That write-up (still on `income-sources`) says "Android's resource compiler
rejected all five icons and fell back to the default launcher icon". That is not
accurate and the two documents should not disagree:

- a resource the compiler rejects **fails the build**, but an APK was built and
  installed successfully;
- so the malformed PNGs were **passed through** the resource pipeline untouched
  (Android's pipeline is known to skip PNG optimisation for debug builds) and
  reached the device as invalid images, which the **launcher** then could not
  decode — which is what produces the default icon.

The root cause and the fix are unchanged; only the mechanism description was
wrong. `docs/2026-09-29.md` records the corrected version.

## Files changed

| File | Change |
|---|---|
| `android/.../MainActivity.java` | Runtime entry-page probe, main-frame error reporting, debug-gated build stamp |
| `scripts/gen-icons.mjs` | 108dp adaptive foregrounds, shared `encodePng`, geometry factored out, PNG-format documentation |
| `android/.../res/mipmap-*/ic_launcher_foreground.png` | Regenerated at native size (5 densities) |
| `android/.../res/mipmap-*/ic_launcher{,_round}.png` | Regenerated with the corrected chunk writer (from `22ba9ea`) |
| `android/.../res/mipmap-anydpi-v26/ic_launcher{,_round}.xml` | Adaptive icons (from `22ba9ea`) |
| `android/.../AndroidManifest.xml` | `android:roundIcon` declared |
| `android/app/build.gradle` | Corrected the stale asset-path comment; `versionCode 2` / `versionName "1.1"` |
| `.github/workflows/ci.yml` | APK content assertions, versioned artifact names, run summary |
| `docs/2026-09-29.md` | Session log + byte-level post-mortem |

## Verification

- [x] `npm test` — **26/26 passing** on this branch. (30/30 on `income-sources`,
      which additionally carries the income tests; this branch has no engine or
      store changes.)
- [x] All **15** regenerated PNGs decode clean: correct dimensions, bit depth 8,
      colour type 6, **valid CRCs**, zero trailing bytes, inflated row stride
      exactly `height × (1 + width × 4)`.
- [x] ASCII raster of the mdpi foreground confirms the intended E-bracket + two
      bars, correctly centred inside the safe zone.
- [x] `.github/workflows/ci.yml` parses as valid YAML.
- [x] `MainActivity.java` delimiter balance verified with a comment/string-aware
      lexer **calibrated against the known-good committed revision** (a naive
      counter gives false positives — `"downloads://"` and
      `"file:///android_asset/"` both contain `//`).
- [x] CI green on this branch, and the new asset assertions pass — an artifact
      from this branch was built, installed and booted on the device.
- [x] On-device: **the user confirms the app now runs** — it boots past the blank
      failure page, so the entry-path fix and the regenerated icons are correct
      on real hardware. The exact run/artifact and the boot-stamp toast text were
      not reported back.

**Not verifiable from the development machine, only end-to-end:** the APK build
itself. This machine has no JDK, Gradle or Android SDK (also no Python and no
`gh`), so every build and device check round-trips through CI to a physical
phone — which is the main motivation for items 3 and 4 above. The device result
above is reported by the user, not observed locally.

## Risk & compatibility

- **No web-app behaviour change.** Nothing under `evalue_mobile/` is touched, so
  the PWA and browser behaviour are byte-identical. No service-worker cache bump
  is needed because the shell is unchanged.
- **No new permissions.** Still no `INTERNET`; `blockNetworkLoads(true)` and the
  asset-only URL filter are intact. The app remains hermetic and offline.
- **Installs over v1.0.** `versionCode 2` / `versionName "1.1"` means no
  signature or version conflict.
- **Uninstall before installing, when testing.** Android caches launcher icons
  per package, so install-over can leave the old icon on screen and make a
  correct build look broken.
- **Runtime probing is cheap.** `resolveEntryPath()` does at most three
  `AssetManager.open()` calls plus a fallback listing, once, in `onCreate`.

## Follow-ups (not in this PR)

- Android emulator job in CI so the APK can be booted and screenshotted without
  a physical phone.
- Derive the Android launcher icons from the existing PWA icon at build time, so
  there is one icon source of truth instead of two hand-maintained generators.
- Delete `fix/apk-boot-and-icons` after this merges.
