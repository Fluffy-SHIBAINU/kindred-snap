import { randomUUID } from "node:crypto";
import { selectHeaderReader, type BillHeader, type BillHeaderReader } from "@/lib/adapters/extract";
import type { Store } from "@/lib/adapters/store/types";
import { hospitals, searchHospitals, type Hospital } from "@/lib/hospitals";
import type { Document } from "@/lib/types";
import { fastScanE2e } from "./fastScanE2e";

/**
 * A photo of a real bill as a way into Fast Scan (BILL_PHOTO): the person agrees, the photo is read for four values, our
 * own code matches the hospital, the person confirms, and only then the existing start runs and the photo is stored with
 * the new case. Real bills reach this module only through that flow, for the signed-in owner. Nothing from a bill (no
 * value, no file name, no model reply) goes into an audit row, a log line or an error: only the event, the document id
 * and an outcome word.
 */

type Env = Record<string, string | undefined>;

declare global {
  /** Tests only: a fake reader in place of Gemini, as __snapWaive is for Waive. Nothing in the app sets it. */
  var __snapPhotoReader: BillHeaderReader | undefined;
}

/**
 * The largest photo the server takes. Vercel takes request bodies up to 4.5 MB
 * (https://vercel.com/docs/functions/limitations#request-body-size); the clients shrink to under 3 MB, and this leaves
 * room for the form around it. The shared MAX_BODY_BYTES (api.ts) is not changed.
 */
export const MAX_PHOTO_BYTES = 3_500_000;

/** Why a photo is refused before any read: not a JPEG, too large, or it still carries a location. */
export type PhotoRefusal = "type" | "too_large" | "location";

/**
 * Whether a JPEG still carries a location: an EXIF block with a GPS pointer (tag 0x8825 in IFD0) or XMP with GPS fields.
 * The segments are walked up to the image data; a file that does not walk as a JPEG answers "malformed".
 */
export function locationIn(jpeg: Uint8Array): boolean | "malformed" {
  const b = Buffer.from(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return "malformed";
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return "malformed";
    const marker = b[i + 1]!;
    // fill bytes, and markers with no length (TEM, RSTn)
    if (marker === 0xff) { i += 1; continue; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    // start of scan or end of image: no metadata after this point
    if (marker === 0xda || marker === 0xd9) return false;
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) return "malformed";
    const seg = b.subarray(i + 4, i + 2 + len);
    if (marker === 0xe1) {
      if (seg.subarray(0, 6).toString("latin1") === "Exif\0\0" && exifHasGps(seg.subarray(6))) return true;
      if (/GPS(Latitude|Longitude|Altitude|Coordinates)/.test(seg.toString("latin1"))) return true;
    }
    i += 2 + len;
  }
  return "malformed";
}

/** A TIFF header and IFD0, in either byte order: true when IFD0 holds the GPS IFD pointer. */
function exifHasGps(tiff: Buffer): boolean {
  if (tiff.length < 8) return false;
  const order = tiff.subarray(0, 2).toString("latin1");
  if (order !== "II" && order !== "MM") return true; // unreadable EXIF: treated as carrying a location
  const u16 = (o: number) => (order === "II" ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o: number) => (order === "II" ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  const ifd = u32(4);
  if (ifd + 2 > tiff.length) return true;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) {
    const at = ifd + 2 + k * 12;
    if (at + 2 > tiff.length) return true;
    if (u16(at) === 0x8825) return true;
  }
  return false;
}

/** The server's own check of a photo: a JPEG by its first bytes, under the size limit, with no location left in it. */
export function checkPhoto(bytes: Uint8Array): PhotoRefusal | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return "type";
  if (bytes.length > MAX_PHOTO_BYTES) return "too_large";
  const loc = locationIn(bytes);
  if (loc === "malformed") return "type";
  return loc ? "location" : null;
}

const limit = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v != null && v.trim() !== "" && Number.isInteger(n) && n >= 0 ? n : fallback;
};
/** Reads one account may send in a UTC day (default 10) and all accounts together (default 200), from the environment. */
export const photoLimits = (env: Env = process.env) => ({
  perAccount: limit(env.BILL_PHOTO_READS_PER_ACCOUNT, 10),
  perDay: limit(env.BILL_PHOTO_READS_PER_DAY, 200),
});

// "St." and "Saint", "&" and "and", punctuation and a leading "The" never decide a match
const norm = (s: string) =>
  s.toLowerCase().replace(/&/g, " and ").replace(/\bst\.?(?=\s)/g, "saint").replace(/[^a-z0-9 ]+/g, " ").replace(/^\s*the\s+/, "").replace(/\s+/g, " ").trim();

/**
 * The hospital list entry the printed name names: exactly one with the same name (after `norm`), in the printed state
 * when one was read. None or more than one is no match: the person chooses from the list, which opens with the printed
 * name; Snap never chooses for them.
 */
export function matchHospital(name: string | null, state: string | null, list: Hospital[] = hospitals()): Hospital | null {
  if (!name) return null;
  const want = norm(name);
  if (!want) return null;
  const same = list.filter((h) => norm(h.name) === want && (!state || h.state === state));
  return same.length === 1 ? same[0]! : null;
}

/** What the read answers to the client: the four values for the person to confirm, the match, and the list's search. */
export type PhotoRead = {
  screen: "photo";
  hospitalName: string | null;
  hospitalAddress: string | null;
  hospitalState: string | null;
  /** As the questions show a balance ("1,234.56"); empty when not read. */
  amount: string;
  statementDate: string | null;
  match: Hospital | null;
  /** The picker's search when there is no single match (printedQuery): the printed name's leading words, or empty. */
  query: string;
};

export type ReadFailure = "limit" | "unreadable" | "failed" | PhotoRefusal;
export type ReadOutcome = { ok: true; read: PhotoRead } | { ok: false; error: ReadFailure };

export type PhotoDeps = { reader?: BillHeaderReader | null; env?: Env; now?: () => Date; list?: Hospital[] };

const dollars = (cents: number | null) => (cents == null ? "" : (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** One outcome word per read, and nothing else: no value, no reply, no error text. */
const note = (outcome: string) => console.info(`bill photo read: ${outcome}`);

/**
 * Reads one photo for the signed-in account. The photo is checked first (nothing is counted or sent for a refused one),
 * then the read is counted against both daily limits, then sent. Nothing is stored: not the photo, not the read.
 */
export async function readPhoto(store: Store, accountId: string, bytes: Uint8Array, deps: PhotoDeps = {}): Promise<ReadOutcome> {
  const refused = checkPhoto(bytes);
  if (refused) {
    note(refused);
    return { ok: false, error: refused };
  }
  const reader = deps.reader !== undefined ? deps.reader : (globalThis.__snapPhotoReader ?? fastScanE2e()?.photoReader ?? selectHeaderReader(deps.env ?? process.env));
  if (!reader) {
    note("no_reader");
    return { ok: false, error: "failed" };
  }
  const { perAccount, perDay } = photoLimits(deps.env);
  const day = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  const claim = await store.photoReads.claim(accountId, day, perAccount, perDay);
  if (claim !== "ok") {
    note(`limit_${claim}`);
    return { ok: false, error: "limit" };
  }
  let r;
  try {
    r = await reader.read(bytes);
  } catch {
    r = { status: "failed" as const };
  }
  note(r.status);
  if (r.status === "unreadable") return { ok: false, error: "unreadable" };
  if (r.status !== "ok") return { ok: false, error: "failed" };
  return { ok: true, read: shape(r.read, deps.list) };
}

function shape(h: BillHeader, list?: Hospital[]): PhotoRead {
  const match = matchHospital(h.hospitalName, h.hospitalState, list);
  return {
    screen: "photo",
    hospitalName: h.hospitalName,
    hospitalAddress: h.hospitalAddress,
    hospitalState: h.hospitalState,
    amount: dollars(h.amountOwedCents),
    statementDate: h.statementDate,
    match,
    query: match ? "" : printedQuery(h.hospitalName, list),
  };
}

/**
 * The search the list opens with when no single hospital matches: the longest run of whole leading words of the printed
 * name that the list's own search finds at least one hospital for ("Riverbend Community Hosp. East Campus" opens as
 * "Riverbend Community"), or empty when not even the first word finds one. It only fills the search; the person chooses.
 */
export function printedQuery(name: string | null, list: Hospital[] = hospitals()): string {
  const words = (name ?? "").slice(0, 100).split(/\s+/).filter(Boolean);
  for (let n = words.length; n > 0; n--) {
    const q = words.slice(0, n).join(" ");
    if (searchHospitals(q, 1, list).length) return q;
  }
  return "";
}

/**
 * Stores the confirmed photo with the case startScan just made: its `documents` row first (kind bill, no file name, the
 * confirmed statement date as its one field), then the file in the private bucket, then the audit row (event, document
 * id, outcome). The row comes first so a file never exists without a row naming it: the case's purge and account
 * deletion always find it. Any failure purges the case (its rows and any file they name) and throws.
 */
export async function keepPhoto(store: Store, caseId: string, ownerId: string, bytes: Uint8Array, confirmed: { balanceCents: number | null; statementDate: string | null }, at: string): Promise<void> {
  const id = randomUUID();
  const path = `cases/${caseId}/${id}.jpg`;
  try {
    const c = await store.cases.get(caseId);
    if (!c) throw new Error("bill photo: the new case is missing");
    if (confirmed.balanceCents != null) await store.cases.put({ ...c, balanceCents: confirmed.balanceCents, updatedAt: at });
    const doc: Document = {
      id, caseId, kind: "bill", fileName: "", pages: 1, status: "pending", uploadedAt: at, storagePath: path,
      fields: confirmed.statementDate
        ? [{ key: "statement_date", value: confirmed.statementDate, originalValue: confirmed.statementDate, confidence: 1, editedBy: ownerId, editedAt: at, source: { documentId: id, page: 1, quote: "" } }]
        : [],
    };
    await store.documents.put(doc);
    await store.files.put(path, bytes, "image/jpeg");
    await store.appendAudit(caseId, { at, actor: ownerId, role: "helper", action: "document.uploaded", details: { documentId: id, outcome: "stored" } });
  } catch (e) {
    // the purge removes the case, its row and the file the row names
    await store.purgeCase(caseId, ownerId).catch(() => undefined);
    console.error("bill photo: not stored; the new case was removed");
    throw e;
  }
}

/** The stored photo of a case, for its owner only: the caller has checked the session owns the case. */
export async function photoOf(store: Store, caseId: string): Promise<Uint8Array | null> {
  const doc = (await store.documentsFor(caseId)).find((d) => d.kind === "bill" && d.storagePath);
  return doc?.storagePath ? store.files.get(doc.storagePath) : null;
}
