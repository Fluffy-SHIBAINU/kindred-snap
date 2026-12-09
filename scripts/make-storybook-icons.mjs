/**
 * Redraws the home-screen icons: the same viewfinder mark, coral ground, ink stroke, no alpha.
 * Uses node:zlib only. Run: node scripts/make-storybook-icons.mjs
 */
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const CORAL = [0xff, 0x6b, 0x4a];
const INK = [0x2b, 0x2a, 0x3a];

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  const out = Buffer.alloc(4);
  out.writeUInt32BE(~c >>> 0);
  return out;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, body, crc32(body)]);
}

/** Distance from point to a segment, for a round-capped stroke. */
function segDist(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / (abx * abx + aby * aby)));
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  return Math.hypot(dx, dy);
}

function draw(size) {
  const ss = 4;
  const n = size * ss;
  const acc = new Float64Array(size * size * 3);
  const r = n * 0.034;
  const inset = n * 0.27;
  const arm = n * 0.46;
  const brackets = [
    [inset, inset, arm, inset, inset, inset, inset, arm],
    [n - arm, inset, n - inset, inset, n - inset, inset, n - inset, arm],
    [inset, n - inset, arm, n - inset, inset, n - arm, inset, n - inset],
    [n - arm, n - inset, n - inset, n - inset, n - inset, n - arm, n - inset, n - inset],
  ];
  const barA = n * 0.38;
  const barB = n * 0.62;
  const mid = n * 0.5;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let ink = false;
      for (const b of brackets) {
        if (segDist(x, y, b[0], b[1], b[2], b[3]) <= r || segDist(x, y, b[4], b[5], b[6], b[7]) <= r) ink = true;
      }
      if (segDist(x, y, barA, mid, barB, mid) <= r) ink = true;
      const ox = Math.floor(x / ss);
      const oy = Math.floor(y / ss);
      const i = (oy * size + ox) * 3;
      const src = ink ? INK : CORAL;
      acc[i] += src[0];
      acc[i + 1] += src[1];
      acc[i + 2] += src[2];
    }
  }
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const samples = ss * ss;
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 3;
      const o = row + 1 + x * 3;
      raw[o] = Math.round(acc[i] / samples);
      raw[o + 1] = Math.round(acc[i + 1] / samples);
      raw[o + 2] = Math.round(acc[i + 2] / samples);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return png;
}

const targets = [
  ["public/icon-192.png", 192],
  ["public/icon-512.png", 512],
  ["src/app/apple-icon.png", 180],
  ["src/app/icon.png", 32],
];
for (const [path, size] of targets) {
  writeFileSync(path, draw(size));
  console.log(path, size);
}
