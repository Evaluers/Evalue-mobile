#!/usr/bin/env node
/* Generates the Android launcher icon: the Evalue logo — the white
   chevron-and-bars mark on the blue→violet gradient tile, echoing
   `linear-gradient(135deg, var(--accent), var(--extra))` in css/style.css and
   the inline SVG in index.html. The mark's geometry below is copied from that
   SVG, so the launcher icon and the in-app logo stay the same drawing.

   Run: node scripts/gen-icons.mjs — the output is committed.

   One source of truth for the gradient: TILE_GRADIENT paints the legacy tiles
   and is also written into res/drawable/ic_launcher_background.xml, which is the
   adaptive icon's background layer. The two can no longer drift apart.

   Sizing: `ic_launcher` is a 48dp bitmap (48/72/96/144/192 px) while an
   adaptive-icon foreground is a 108dp layer (108/162/216/324/432 px). The
   launcher masks that layer down to the central 72dp ("safe zone"), so the mark
   is drawn inside it. Mixing the two grids up still *works* — Android just
   stretches the bitmap 2.25x and the mark comes out soft — which is why each
   layer is generated at its own native resolution. */
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/* The brand gradient, darkened from the UI's #6ea8ff → #b07cff by dropping the
   lightness while keeping the hue, so the icon reads as the same logo without
   glowing on a dark home screen. */
export const TILE_GRADIENT = { from: [0x1f, 0x4f, 0xd0], to: [0x6a, 0x2f, 0xd0] };

/** The mark, in the 100×100 viewBox of the in-app SVG (round caps and joins). */
export const MARK_STROKES = [
  { x1: 68, y1: 24, x2: 22, y2: 24, w: 7 },    // top arm
  { x1: 22, y1: 24, x2: 44, y2: 50, w: 7 },    // upper diagonal
  { x1: 44, y1: 50, x2: 22, y2: 76, w: 7 },    // lower diagonal
  { x1: 22, y1: 76, x2: 68, y2: 76, w: 7 },    // bottom arm
  { x1: 54, y1: 14, x2: 54, y2: 86, w: 4.5 },  // bar 1
  { x1: 63, y1: 14, x2: 63, y2: 86, w: 4.5 },  // bar 2
];

const SS = 4;               // supersamples per axis (3.5k colors → smooth edges)
const CORNER = 0.26;        // legacy tile corner radius, as a fraction of size
const FG_PAD = 0.13;        // adaptive foreground margin around the viewBox
const MARK = [255, 255, 255];

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ table[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function chunk(tag, data) {
  // PNG chunk = 4-byte length + type + data + CRC = data.length + 12 total,
  // i.e. the buffer holds body (type+data) plus 8 bytes of length+CRC.
  const body = Buffer.concat([Buffer.from(tag, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function encodePng(size, rows) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // colour type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Distance from a point to a line segment — the stroke's round-capped centre. */
function segmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Is this viewBox point (0..100) on the mark? */
export function markHit(ux, uy) {
  return MARK_STROKES.some((s) => segmentDistance(ux, uy, s.x1, s.y1, s.x2, s.y2) <= s.w / 2);
}

/** Rounded square or disc, in pixels. */
function inTile(px, py, size, shape) {
  if (shape === "circle") return Math.hypot(px - size / 2, py - size / 2) <= size / 2;
  const dx = Math.max(Math.abs(px - size / 2) - size * (0.5 - CORNER), 0);
  const dy = Math.max(Math.abs(py - size / 2) - size * (0.5 - CORNER), 0);
  return Math.hypot(dx, dy) <= size * CORNER;
}

/**
 * Legacy launcher icon: the gradient tile with the mark on top. The tile is
 * drawn full-bleed and the mark uses the logo's own viewBox, so this is the
 * in-app logo at icon size. `shape` picks the tile outline ("rounded" for
 * `ic_launcher`, "circle" for `ic_launcher_round`).
 */
export function renderTile(size, { gradient = TILE_GRADIENT, shape = "rounded" } = {}) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte + RGBA per pixel
    row[0] = 0;                             // filter: none
    for (let x = 0; x < size; x++) {
      let tile = 0;
      let mark = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          if (!inTile(px, py, size, shape)) continue;
          tile++;
          if (markHit((px / size) * 100, (py / size) * 100)) mark++;
        }
      }
      const n = SS * SS;
      // CSS `linear-gradient(135deg, …)` runs corner to corner, so the position
      // along the gradient line is simply (x + y) / (2 * size).
      const t = (x + 0.5 + (y + 0.5)) / (2 * size);
      const cover = tile ? mark / tile : 0;
      const o = 1 + x * 4;
      for (let c = 0; c < 3; c++) {
        const base = gradient.from[c] + (gradient.to[c] - gradient.from[c]) * t;
        row[o + c] = Math.round(base + (MARK[c] - base) * cover);
      }
      row[o + 3] = Math.round((tile / n) * 255);
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Adaptive foreground layer: a 108dp canvas containing only the mark, kept
 * inside the central 72dp safe zone so no launcher mask clips it. `FG_PAD`
 * leaves the mark at roughly the same share of the tile as in the app logo.
 */
export function renderForeground(size, { pad = FG_PAD } = {}) {
  const inner = size * (1 - pad * 2);
  const origin = (size - inner) / 2;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    row[0] = 0;
    for (let x = 0; x < size; x++) {
      let mark = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ux = ((x + (sx + 0.5) / SS - origin) / inner) * 100;
          const uy = ((y + (sy + 0.5) / SS - origin) / inner) * 100;
          if (markHit(ux, uy)) mark++;
        }
      }
      const o = 1 + x * 4;
      row[o] = MARK[0];
      row[o + 1] = MARK[1];
      row[o + 2] = MARK[2];
      row[o + 3] = Math.round((mark / (SS * SS)) * 255);
    }
    rows.push(row);
  }
  return rows;
}

const hex = (rgb) => rgb.map((c) => c.toString(16).padStart(2, "0")).join("");

/** The adaptive icon's background layer, generated from the same gradient. */
export function backgroundDrawable(gradient = TILE_GRADIENT) {
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Generated by scripts/gen-icons.mjs — edit TILE_GRADIENT there, not here. -->
<shape xmlns:android="http://schemas.android.com/apk/res/android"
       android:shape="rectangle">
  <!-- android:angle is ANTICLOCKWISE from 0 = left→right, so 315 runs
       top-left → bottom-right: the same 135deg gradient as the app logo. -->
  <gradient
      android:angle="315"
      android:type="linear"
      android:startColor="#${hex(gradient.from)}"
      android:endColor="#${hex(gradient.to)}" />
</shape>
`;
}

// [density, legacy 48dp icon size]
const densities = [
  ["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192],
];

export function main() {
  for (const [d, s] of densities) {
    const dir = join(root, "android/app/src/main/res/mipmap-" + d);
    mkdirSync(dir, { recursive: true });
    // 48dp → 108dp is a 2.25x jump; the foreground is generated at that scale
    // so the launcher never upscales a too-small bitmap.
    const fgSize = Math.round(s * (108 / 48));
    writeFileSync(join(dir, "ic_launcher.png"), encodePng(s, renderTile(s, { shape: "rounded" })));
    writeFileSync(join(dir, "ic_launcher_round.png"), encodePng(s, renderTile(s, { shape: "circle" })));
    writeFileSync(join(dir, "ic_launcher_foreground.png"), encodePng(fgSize, renderForeground(fgSize)));
    console.log(`mipmap-${d}: tile + round (${s}px) + foreground (${fgSize}px)`);
  }
  const drawableDir = join(root, "android/app/src/main/res/drawable");
  mkdirSync(drawableDir, { recursive: true });
  writeFileSync(join(drawableDir, "ic_launcher_background.xml"), backgroundDrawable());
  console.log(`drawable/ic_launcher_background.xml (#${hex(TILE_GRADIENT.from)} → #${hex(TILE_GRADIENT.to)})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
