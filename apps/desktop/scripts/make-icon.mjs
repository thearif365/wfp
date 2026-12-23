// Draws the app icon (a building frame on a dark rounded square) as build/icon.png, 512 x 512, with no image tools.
// electron-builder turns it into the Windows .ico. Run again only to change the icon: node scripts/make-icon.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const S = 512;
const px = Buffer.alloc(S * S * 4);
const put = (x, y, [r, g, b], a) => {
  const i = (y * S + x) * 4;
  const A = a / 255, B = px[i + 3] / 255, out = A + B * (1 - A);
  if (!out) return;
  px[i] = Math.round((r * A + px[i] * B * (1 - A)) / out);
  px[i + 1] = Math.round((g * A + px[i + 1] * B * (1 - A)) / out);
  px[i + 2] = Math.round((b * A + px[i + 2] * B * (1 - A)) / out);
  px[i + 3] = Math.round(out * 255);
};
// Coverage with 4x4 supersampling, for smooth edges.
const shape = (inside, colour) => {
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let n = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) if (inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) n++;
    if (n) put(x, y, colour, Math.round((n / 16) * 255));
  }
};
const rounded = (r, m) => (x, y) => {
  const cx = Math.min(Math.max(x, m + r), S - m - r), cy = Math.min(Math.max(y, m + r), S - m - r);
  return x >= m && x <= S - m && y >= m && y <= S - m && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
// A building frame in amber (the app's attention colour): a beam on three columns, with a base line.
const box = (x0, y0, x1, y1) => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const AMBER = [242, 169, 0];
shape(rounded(96, 16), [31, 35, 40]);
shape(box(104, 128, 408, 176), AMBER);
for (const x of [120, 232, 344]) shape(box(x, 176, x + 48, 368), AMBER);
shape(box(88, 384, 424, 408), [250, 246, 236]);

const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log(`icon: ${out} (${png.length} bytes)`);
