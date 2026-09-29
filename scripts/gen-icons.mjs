#!/usr/bin/env node
/* Generates launcher icons (dark disc + white mark) at all Android densities.
   Run: node scripts/gen-icons.mjs  — output is committed.
   Emits proper RGBA PNGs (filter byte + 4 bytes/pixel per row).

   Two different size grids are involved and mixing them up is a silent bug:

     - the legacy `ic_launcher` bitmap is 48dp  → 48/72/96/144/192 px
     - an adaptive-icon foreground layer is 108dp → 108/162/216/324/432 px
       (the launcher masks it to the central 72dp, the "safe zone")

   Emitting a 48dp bitmap for the 108dp foreground layer still *works* — Android
   just stretches it 2.25x and the mark comes out soft — so nothing fails loudly.
   Each foreground is therefore generated at its own native resolution. */
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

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

function encodePng(size, rows) {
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

const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

/** The E-bracket plus two bars, echoed from the app logo, on a bare canvas. */
function markHits(x, y, geo) {
  const { eLx, eRx, eTop, eBot, armW, thick, armMidY, bar1x, bar2x, barTop, barBot } = geo;
  return (
    inRect(x, y, eLx, eTop, eRx, eBot) ||
    inRect(x, y, eRx, eTop, eRx + armW, eTop + thick) ||
    inRect(x, y, eRx, armMidY - thick / 2, eRx + armW, armMidY + thick / 2) ||
    inRect(x, y, eRx, eBot - thick, eRx + armW, eBot) ||
    inRect(x, y, bar1x, barTop, bar1x + thick, barBot) ||
    inRect(x, y, bar2x, barTop, bar2x + thick, barBot)
  );
}

/** Legacy launcher icon: dark disc, mark drawn directly on it. */
function drawIcon(size) {
  const bg = [11, 16, 32];
  const fg = [232, 238, 250];
  const cx = size / 2, cy = size / 2;
  const r = size * 0.47;
  const thick = size * 0.055;
  const eLx = size * 0.26, eRx = size * 0.40;
  const eTop = size * 0.29, eBot = size * 0.71;
  const armW = size * 0.16;
  const armMidY = size * 0.50;
  const bar1x = size * 0.52, bar2x = size * 0.63;
  const barTop = size * 0.29, barBot = size * 0.71;
  const geo = { eLx, eRx, eTop, eBot, armW, thick, armMidY, bar1x, bar2x, barTop, barBot };

  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte + RGBA per pixel
    row[0] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const d2 = (x - cx) ** 2 + (y - cy) ** 2;
      let px = [0, 0, 0, 0];                 // transparent outside the disc
      if (d2 <= r * r) px = [...bg, 255];
      if (markHits(x, y, geo) && px[3] === 255) px = [...fg, 255];
      const o = 1 + x * 4;
      row[o] = px[0]; row[o + 1] = px[1]; row[o + 2] = px[2]; row[o + 3] = px[3];
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Adaptive foreground layer: 108dp canvas, transparent, mark kept inside the
 * central 72dp safe zone so no launcher mask clips it. `pad` pulls the mark in
 * from the canvas edge — 0.13 leaves the mark at roughly 60% of the safe zone,
 * which reads at icon size without crowding the mask.
 */
function drawForeground(size) {
  const fg = [232, 238, 250];
  const pad = size * 0.13;
  const inner = size - pad * 2;
  const cx = size / 2, cy = size / 2;
  const thick = inner * 0.075;
  const eLx = cx - inner * 0.30, eRx = cx - inner * 0.10;
  const eTop = cy - inner * 0.30, eBot = cy + inner * 0.30;
  const armW = inner * 0.22;
  const armMidY = cy;
  const bar1x = cx + inner * 0.04, bar2x = cx + inner * 0.17;
  const barTop = eTop, barBot = eBot;
  const geo = { eLx, eRx, eTop, eBot, armW, thick, armMidY, bar1x, bar2x, barTop, barBot };

  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    row[0] = 0;
    for (let x = 0; x < size; x++) {
      const px = markHits(x, y, geo) ? [...fg, 255] : [0, 0, 0, 0];
      const o = 1 + x * 4;
      row[o] = px[0]; row[o + 1] = px[1]; row[o + 2] = px[2]; row[o + 3] = px[3];
    }
    rows.push(row);
  }
  return rows;
}

// [density, legacy 48dp icon size]
const densities = [
  ["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192],
];
// 48dp → 108dp is a 2.25x jump; the foregrounds are generated at that scale so
// the launcher never upscales a too-small bitmap.
const FOREGROUND_RATIO = 108 / 48;

for (const [d, s] of densities) {
  const dir = join(root, "android/app/src/main/res/mipmap-" + d);
  mkdirSync(dir, { recursive: true });
  const fgSize = Math.round(s * FOREGROUND_RATIO);
  writeFileSync(join(dir, "ic_launcher.png"), encodePng(s, drawIcon(s)));
  writeFileSync(join(dir, "ic_launcher_round.png"), encodePng(s, drawIcon(s)));
  writeFileSync(join(dir, "ic_launcher_foreground.png"), encodePng(fgSize, drawForeground(fgSize)));
  console.log(`mipmap-${d}: launcher + round (${s}px) + foreground (${fgSize}px)`);
}
