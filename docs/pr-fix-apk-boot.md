# fix(apk): app now boots + real launcher icon

## Context

Testing the first APK on a device surfaced two blockers: the app didn't boot at
all ("web page can't be loaded"), and the launcher showed Android's default
icon instead of the Evalue mark. Both were build-time bugs in the APK wrapper —
the web app itself was fine.

## Root causes & fixes

### 1. WebView had nothing to load

`MainActivity` loaded `file:///android_asset/evalue/index.html`, but the Gradle
config maps the `evalue_mobile/` folder's **contents** to the asset root:

```gradle
assets.srcDirs = [file('../../evalue_mobile')]   // contents → assets/ root
```

So inside the APK, `index.html` lives at `android_asset/index.html` and the
`/evalue/` prefix pointed at nothing → "web page can't be loaded".

**Fix:** load `file:///android_asset/index.html` (with a comment explaining the
mapping so this doesn't regress).

### 2. Every launcher icon PNG was malformed

The icon generator wrote each PNG chunk 4 bytes too long — `Buffer.alloc(body
.length + 12)` where a chunk is length + type + data + CRC = `body.length + 8`.
That inserted 4 junk bytes after **every** chunk, corrupting the file right
after the IHDR header (found by hexdumping the output: a real PNG walk
imploded at byte 33). Android's resource compiler rejected all five icons and
fell back to the default launcher icon.

**Fix:**
- Correct chunk writer (`+ 8`), proper RGBA row stride (filter byte + 4 bytes
  per pixel).
- Regenerated all densities (`mdpi`→`xxxhdpi`) as `ic_launcher.png`,
  `ic_launcher_round.png`, and `ic_launcher_foreground.png`.
- Added **adaptive icons** (`mipmap-anydpi-v26/ic_launcher*.xml`): dark
  background + foreground layer, so Android 8+ shows a clean themed icon
  instead of a shrunken legacy square.
- Verified the output by decoding the PNGs back: IHDR dimensions/depth/colour
  type correct, inflate produces exactly `size * 4 + 1` bytes per image, and a
  raster render shows the intended E-mark on the dark disc.

### 3. Install-over compatibility

`versionCode 2`, `versionName "1.1"` — the fixed APK installs **over** the
broken v1.0 build instead of failing with a signature/version conflict.

## Verification

- [x] All 15 PNGs re-validated structurally (dims, bit depth, colour type,
  inflated row-stride exact match)
- [x] Icon art visually confirmed via raster render
- [x] `node --check` on the generator; gradle files untouched except version
- [x] 30/30 Node tests pass (no web-app behaviour change in this PR)
- [ ] On-device: APK installs over the old one, boots to the password screen,
  and shows the Evalue icon in the launcher

## Notes

- Branch was cut from `develop` (before `income-sources`) so this fix merges
  independently and unblocks device testing.
