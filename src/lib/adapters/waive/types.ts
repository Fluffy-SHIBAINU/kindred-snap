/**
 * A hospital's policy sheet as Waive serves it at `GET <WAIVE_URL>/atlas/<ccn>.json`. Shape read from Waive's source
 * (waive-data, src/waive/web/routes_atlas.py `atlas_json` and src/waive/atlas/schema.py `ProcedureSheet`):
 * - published: 200, `{ hospital: { ccn, state, ... }, version, status: "published", eligibility, ..., second_check?, ledger }`;
 * - newest version held or waiting for a check: 200, `{ ccn, name, city, state, status: "under_review", ledger }`, no version;
 * - no such hospital or no sheet: 404 (an HTML page).
 * Only what the cleared-sheet gate needs is typed. The eligibility and programs bodies stay raw: the rules engine
 * (src/lib/fastScan) reads them.
 */

/** Who checked the published version a second time (Waive `repo.second_check`). Only `kind: "person"` counts in Snap. */
export type SecondCheck = { kind: string; publishedVersion: number | null };

export type WaiveSheet = {
  ccn: string;
  /** The hospital's state, from the sheet; null when the body has none. */
  state: string | null;
  /** The served version; null when the sheet is held (Waive serves no version then). */
  version: number | null;
  held: boolean;
  secondCheck: SecondCheck | null;
  /** The sheet's `eligibility` section, untouched. */
  eligibility: unknown;
  /** The sheet's `programs` section, untouched; the key is absent when Waive serves none (src/lib/fastScan/sheet.ts reads it). */
  programs?: unknown;
};

export type SheetFetch =
  | { ok: true; sheet: WaiveSheet }
  /** missing: Waive has no sheet for the hospital (404). unreachable: no answer (network, timeout, 5xx, no URL set).
   * error: an answer Snap cannot use (another status, not JSON, a sign-in page, another hospital's sheet). */
  | { ok: false; reason: "missing" | "unreachable" | "error" };

/** Where Snap reads sheets from. LiveWaive reads Waive at the moment of the scan; FakeWaive serves synthetic sheets in tests. */
export type WaiveSource = { fetchSheet(ccn: string): Promise<SheetFetch> };

/** A CMS Certification Number: six letters or digits. Checked before it goes into a URL. */
export const CCN = /^[0-9A-Z]{6}$/;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const text = (x: unknown) => (typeof x === "string" && x ? x : null);

function readSecondCheck(x: unknown): SecondCheck | null {
  if (!isObject(x) || typeof x.kind !== "string") return null;
  return { kind: x.kind, publishedVersion: Number.isInteger(x.published_version) ? (x.published_version as number) : null };
}

/** Reads a 200 body from `/atlas/<ccn>.json`. Waive's answer is data: anything not in the shapes above is an error. */
export function readSheet(ccn: string, body: unknown): SheetFetch {
  if (!isObject(body)) return { ok: false, reason: "error" };
  if (body.status === "under_review") {
    if (body.ccn !== ccn) return { ok: false, reason: "error" };
    return { ok: true, sheet: { ccn, state: text(body.state), version: null, held: true, secondCheck: null, eligibility: null } };
  }
  const hospital = isObject(body.hospital) ? body.hospital : null;
  if (body.status !== "published" || hospital?.ccn !== ccn) return { ok: false, reason: "error" };
  if (!Number.isInteger(body.version) || (body.version as number) < 1) return { ok: false, reason: "error" };
  return {
    ok: true,
    sheet: {
      ccn,
      state: text(hospital.state),
      version: body.version as number,
      held: false,
      secondCheck: readSecondCheck(body.second_check),
      eligibility: body.eligibility ?? null,
      ...("programs" in body ? { programs: body.programs } : {}),
    },
  };
}
