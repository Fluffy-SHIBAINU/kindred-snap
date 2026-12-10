// Renders fixtures/documents/html/*.html to fixtures/documents/<name>.png with headless Chrome
// and writes fixtures/documents/index.json = [{ sha256, kind, fixtureKey, file, unreadable? }].
// It also writes fixtures/documents/bill-main-exif.jpg, the photo with a GPS block that the staff document route strips.
// No npm dependency: run `node scripts/make-fixture-images.mjs` from the repo root (macOS: Chrome and sips).
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DIR = resolve("fixtures/documents");

// which case each image belongs to; the fixture extractor matches uploads by sha256 through this table
const DOCS = [
  { name: "bill-main", kind: "bill", fixtureKey: "main" },
  { name: "msn-main", kind: "msn", fixtureKey: "main" },
  { name: "income-letter", kind: "income", fixtureKey: "main" },
  { name: "bill-caseb", kind: "bill", fixtureKey: "edge-no-discrepancy" },
  { name: "msn-caseb", kind: "msn", fixtureKey: "edge-no-discrepancy" },
  { name: "bill-ekg", kind: "bill", fixtureKey: "edge-needs-review" },
  { name: "msn-ekg", kind: "msn", fixtureKey: "edge-needs-review" },
  { name: "bill-blurry", kind: "bill", fixtureKey: "edge-unreadable", unreadable: true },
];

/** Renders one page and returns the sha256 of its PNG. */
function render(name) {
  const out = join(DIR, `${name}.png`);
  const r = spawnSync(CHROME, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=850,1100",
    `--screenshot=${out}`, `file://${join(DIR, "html", `${name}.html`)}`,
  ], { stdio: "pipe", timeout: 60_000 });
  if (r.status !== 0) throw new Error(`Chrome failed on ${name}: ${r.stderr}`);
  const sha256 = createHash("sha256").update(readFileSync(out)).digest("hex");
  console.log(name, sha256.slice(0, 12));
  return sha256;
}

const index = [];
const hashes = {};
for (const d of DOCS) {
  const { name, ...rest } = d;
  hashes[name] = render(name);
  index.push({ sha256: hashes[name], ...rest, file: `${name}.png` });
}
writeFileSync(join(DIR, "index.json"), JSON.stringify(index, null, 2) + "\n");

// A JPEG of the synthetic bill with a place in its hidden details, for the test that the phone's redraw drops them.
// The coordinates are invented (open ocean): never put a real photo's EXIF here, the repository is public.
const jpg = join(DIR, "bill-main-exif.jpg");
const sips = spawnSync("sips", ["-s", "format", "jpeg", join(DIR, "bill-main.png"), "--out", jpg], { stdio: "pipe", timeout: 60_000 });
if (sips.status !== 0) { rmSync(jpg, { force: true }); throw new Error(`sips failed: ${sips.stderr}`); }
const plain = readFileSync(jpg);
if (plain[0] !== 0xff || plain[1] !== 0xd8) throw new Error("sips did not write a JPEG");
writeFileSync(jpg, Buffer.concat([plain.subarray(0, 2), exifGps([12, 34, 56], "N", [123, 45, 6], "W"), plain.subarray(2)]));
console.log("bill-main-exif.jpg", createHash("sha256").update(readFileSync(jpg)).digest("hex").slice(0, 12));

/** An APP1 EXIF segment holding only a GPS position (degrees, minutes, seconds), big-endian TIFF. */
function exifGps(lat, latRef, lon, lonRef) {
  const tiff = Buffer.alloc(140);
  let at = 0;
  const u16 = (v) => { tiff.writeUInt16BE(v, at); at += 2; };
  const u32 = (v) => { tiff.writeUInt32BE(v, at); at += 4; };
  const entry = (tag, type, count, value) => { u16(tag); u16(type); u32(count); value(); };
  const ascii = (c) => () => { tiff.write(c, at, "latin1"); at += 4; };
  tiff.write("MM", 0, "latin1"); at = 2; u16(42); u32(8);
  u16(1); entry(0x8825, 4, 1, () => u32(26)); u32(0);                     // IFD0: one pointer to the GPS IFD at 26
  u16(5);                                                                  // GPS IFD: 2 + 5 × 12 + 4 bytes, data from 92
  entry(0x0000, 1, 4, () => { tiff.writeUInt8(2, at); tiff.writeUInt8(3, at + 1); at += 4; });
  entry(0x0001, 2, 2, ascii(latRef));
  entry(0x0002, 5, 3, () => u32(92));
  entry(0x0003, 2, 2, ascii(lonRef));
  entry(0x0004, 5, 3, () => u32(116));
  u32(0);
  for (const v of [...lat, ...lon]) { u32(v); u32(1); }                    // six rationals: value / 1
  const head = Buffer.alloc(10);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(2 + 6 + tiff.length, 2);
  head.write("Exif", 4, "latin1");                                         // followed by two zero bytes
  return Buffer.concat([head, tiff]);
}
