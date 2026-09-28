#!/usr/bin/env node
/* Generates simple launcher icons (dark circle + white mark) at all densities.
   Run: node scripts/gen-icons.mjs  — output is committed, so this is only
   needed if you want to regenerate them. */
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
  const body = Buffer.concat([Buffer.from(tag, "ascii"), data]);
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

// Draw the icon: dark disc, two white vertical bars + an E-like bracket (echoes
// the app's in-app logo).
function drawIcon(size) {
  const bg = [11, 16, 32];
  const fg = [255, 255, 255];
  const rows = [];
  const r = size * 0.48;
  const cx = size / 2, cy = size / 2;
  // mark geometry in unit coords (relative to icon size)
  const barW = size * 0.055;
  const bar1x = size * 0.40, bar2x = size * 0.52;
  const barTop = size * 0.30, barBot = size * 0.70;
  const eLx = size * 0.28, eRx = size * 0.36;   // bracket vertical stroke
  const eTop = size * 0.30, eBot = size * 0.70;
  const eMidW = size * 0.10, eMidY = size * 0.50;
  const thick = barW;

  const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    row[0] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const d2 = (x - cx) ** 2 + (y - cy) ** 2;
      let px = null; // null = outside disc -> transparent
      if (d2 <= r * r) px = bg;
      if (px) {
        const hit =
          inRect(x, y, bar1x, barTop, bar1x + thick, barBot) ||
          inRect(x, y, bar2x, barTop, bar2x + thick, barBot) ||
          inRect(x, y, eLx, eTop, eRx, eBot) ||
          inRect(x, y, eRx, eTop, eRx + eMidW, eTop + thick) ||
          inRect(x, y, eRx, eMidY - thick / 2, eRx + eMidW, eMidY + thick / 2) ||
          inRect(x, y, eRx, eBot - thick, eRx + eMidW, eBot);
        if (hit) px = fg;
      }
      const o = 1 + x * 3;
      if (px) { row[o] = px[0]; row[o + 1] = px[1]; row[o + 2] = px[2]; }
    }
    rows.push(row);
  }
  return Buffer.concat(rows);
}

function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // colour type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(drawIcon(size), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const densities = [
  ["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192],
];
for (const [d, s] of densities) {
  const dir = join(root, "android/app/src/main/res/mipmap-" + d);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "ic_launcher.png"), png(s));
  console.log(`wrote mipmap-${d}/ic_launcher.png (${s}x${s})`);
}
