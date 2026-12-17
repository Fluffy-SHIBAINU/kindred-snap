import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every server action and route handler starts with an access check (src/lib/server/access.ts, caseAccess). This test
 * reads the source text of every "use server" file under src/ and every route.ts under src/app, and fails when an
 * exported action or HTTP handler calls none of the guards below, unless PUBLIC names it with a reason.
 *
 * shortcut: this scans text and does not parse code. A body runs from the `export` line to the first line that is
 * exactly "}" (or is the export line itself when that line ends in "}"), a guard counts when its name is called anywhere in that body (comments stripped, strings not), and an
 * inline "use server" inside a function is not scanned. Upgrade to the TypeScript compiler API when a guard must be
 * the first statement, when bodies stop ending in a bare "}" line, or when inline server actions appear.
 */

const ROOT = process.cwd();

// caseAccess, canOpenCase: src/lib/server/access.ts. requireStaff, currentRole: src/lib/server/auth.ts.
// gated: the file-local DEMO_CONTROLS check in src/app/demo/actions.ts.
const GUARDS = ["caseAccess", "requireViewer", "signedOut", "requireStaff", "currentRole", "gated", "canOpenCase", "getViewerWithoutRecord"];
const GUARD_CALL = new RegExp(`\\b(${GUARDS.join("|")})\\s*\\(`);

const HTTP = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

/** Entries that need no guard, keyed path#NAME: none of them reads or changes a case or staff data. */
const PUBLIC: Record<string, string> = {
  "src/app/sign-in/actions.ts#sendCode": "sign-in step 1: emails a one-time code to whoever asks",
  "src/app/sign-in/actions.ts#verifyCode": "sign-in step 2: checks the code; Supabase decides",
  "src/app/auth/callback/route.ts#GET": "sign-in email link: exchanges the code for a session",
  "src/app/sign-in/route.ts#GET": "redirects to Kindred ID's Google login, or back to a checked Snap path when already signed in",
  "src/app/private/[[...rest]]/route.ts#GET": "private mode was removed: redirects to Home and reads nothing",
  "src/app/private/[[...rest]]/route.ts#HEAD": "private mode was removed: redirects to Home and reads nothing",
  "src/app/private/[[...rest]]/route.ts#POST": "private mode was removed: redirects to Home and reads nothing",
  "src/app/practice-bill/route.ts#GET": "downloads the synthetic practice bill fixture; reads no case (public, owner 2026-12-10)",
  "src/app/healthz/route.ts#GET": "health check: returns ok and the deployed commit only",
  // The iPhone app's JSON (/api/v1): the case routes call signedOut (401) and then the web's own action or loader.
  "src/app/api/v1/home/route.ts#GET": "the landing preview's synthetic fixture figures and whether a session is present",
  "src/app/api/v1/session/route.ts#POST": "redeems a one-time sign-in code with its PKCE verifier; no case is read",
  "src/app/app/signed-out/route.ts#GET": "sends the app's sign-out sheet to its fixed callback; reads and writes nothing",
  "src/app/api/v1/stripe/webhook/route.ts#POST": "Stripe's webhook: no session; the Stripe signature over the raw body is checked first, and a bad one gets 400 with nothing written",
  "src/app/app/apple-revoke/route.ts#GET": "sends the app's Apple disconnect sheet to the Issuer or its fixed callback; reads only the cookie's subject, no case",
  "src/app/app/signed-in/route.ts#GET": "issues a one-time sign-in code for the request's own verified session; no case is read",
  "src/app/api/v1/apple/notifications/route.ts#POST": "App Store Server Notifications: no session; Apple's signature in the payload is verified first (Apple's library), and one that does not verify gets 400 with nothing written",
};

/**
 * Fast Scan's entries (PR 3a): each must check the FAST_SCAN switch, so with it off they answer as if they did not exist,
 * and a sign-in guard. Keyed path#NAME, as above.
 */
const FAST_SCAN_ENTRIES = [
  "src/app/api/v1/scan/route.ts#POST",
  "src/app/api/v1/hospitals/route.ts#GET",
  "src/app/(caregiver)/scan/actions.ts#startScanAction",
  "src/app/(caregiver)/scan/actions.ts#answerQuestions",
  "src/app/(caregiver)/scan/actions.ts#saveAnswers",
  "src/app/(caregiver)/scan/actions.ts#runFromReady",
  "src/lib/server/screens.ts#pickerScreen",
  "src/lib/server/screens.ts#questionsScreen",
  "src/lib/server/screens.ts#readyScreen",
  "src/lib/server/screens.ts#scanScreen",
];
const SWITCH_CALL = /\b(fastScanOn|fastScanOrNotFound|fastScanPagesOn)\s*\(/;

/**
 * Fast Scan's web pages (PR 3b) and the loader each one reads. A page checks the switch (and the pay switch,
 * fastScanPagesOn) before anything else, then calls its loader, which checks the switch again, then sign-in and the
 * case's owner (requireViewer, caseAccess).
 */
const FAST_SCAN_PAGES: Record<string, string> = {
  "src/app/(caregiver)/scan/page.tsx": "pickerScreen",
  "src/app/(caregiver)/case/[id]/questions/page.tsx": "questionsScreen",
  "src/app/(caregiver)/case/[id]/ready/page.tsx": "readyScreen",
  "src/app/(caregiver)/case/[id]/scan/page.tsx": "scanScreen",
};

/** The page loaders the web pages and the app's GET routes both run (src/lib/server/screens.ts). */
const LOADER_FILE = "src/lib/server/screens.ts";

/**
 * Every place that runs the investigation (A10). The lock sits inside runInvestigation and resumeInvestigation
 * (src/lib/pipeline.ts), so a new caller is covered too; this list makes adding one a visible change.
 */
const INVESTIGATION_CALLERS = [
  "src/app/(caregiver)/case/[id]/income/actions.ts",
  "src/app/(caregiver)/case/[id]/working/actions.ts",
  "src/lib/server/store.ts", // the demo case's seed: exempt
  "src/lib/server/walk.ts", // practice walk-throughs: exempt (fixtureKey "main")
];

// Floors: today's counts on main. Whoever moves, merges or deletes one of these files updates the floor in the same PR.
const MIN_USE_SERVER_FILES = 9;
const MIN_ROUTE_FILES = 5;

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const files = (readdirSync(join(ROOT, "src"), { recursive: true }) as string[])
  .map((f) => "src/" + f.split(sep).join("/"))
  .filter((f) => /\.tsx?$/.test(f));

const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
const useServerFiles = files.filter((f) => /^\s*["']use server["']/.test(stripComments(read(f))));
const routeFiles = files.filter((f) => f.startsWith("src/app/") && f.endsWith("/route.ts"));

type Entry = { key: string; body: string };

/** Exported functions of one file. Any other export form, or a body with no closing "}" line, is a failure. */
function entries(file: string, onlyHttp: boolean): { found: Entry[]; problems: string[] } {
  const lines = read(file).split("\n");
  const found: Entry[] = [];
  const problems: string[] = [];
  lines.forEach((line, i) => {
    if (!/^export\b/.test(line) || /^export\s+type\b/.test(line)) return;
    const m = line.match(/^export\s+(?:async\s+)?function\s+(\w+)/);
    if (!m) {
      // a route file may export config (dynamic, revalidate) but a handler only as a function; a use-server file may export only async functions
      const named = line.match(/^export\s+(?:const|let|var)\s+(\w+)/)?.[1];
      const list = lines.slice(i).join("\n").match(/^export\s*\{([^}]*)\}/)?.[1].split(",").map((s) => s.trim().split(/\s+as\s+/).pop() ?? "") ?? [];
      const handler = [named, ...list].some((n) => n && HTTP.includes(n));
      if (!onlyHttp || handler) problems.push(`${file}:${i + 1} export this test cannot read: ${line.trim()}`);
      return;
    }
    const name = m[1];
    if (onlyHttp && !HTTP.includes(name)) return;
    // a one-line function is its own body
    const end = /}\s*$/.test(line) ? i + 1 : lines.findIndex((l, j) => j > i && l === "}");
    if (end < 0) problems.push(`${file}#${name} has no closing "}" line`);
    else found.push({ key: `${file}#${name}`, body: stripComments(lines.slice(end === i + 1 ? i : i + 1, end).join("\n")) });
  });
  if (!found.length && !problems.length) problems.push(`${file} exports no function this test can read`);
  return { found, problems };
}

const scanned = [...useServerFiles.map((f) => entries(f, false)), ...routeFiles.map((f) => entries(f, true))];
const all = scanned.flatMap((s) => s.found);
// the loaders: every exported async function of the loader file (its constants and plain helpers are not entries)
const loaderNames = [...read(LOADER_FILE).matchAll(/^export async function (\w+)/gm)].map((m) => `${LOADER_FILE}#${m[1]}`);
const loaders = entries(LOADER_FILE, false).found.filter((e) => loaderNames.includes(e.key));

describe("server entry guards", () => {
  it("scans at least today's files", () => {
    expect(useServerFiles.length, `use-server files: ${useServerFiles.join(", ")}`).toBeGreaterThanOrEqual(MIN_USE_SERVER_FILES);
    expect(routeFiles.length, `route.ts files: ${routeFiles.join(", ")}`).toBeGreaterThanOrEqual(MIN_ROUTE_FILES);
  });

  it("reads every export", () => {
    expect(scanned.flatMap((s) => s.problems)).toEqual([]);
  });

  it("every PUBLIC key names a real export", () => {
    const keys = new Set(all.map((e) => e.key));
    expect(Object.keys(PUBLIC).filter((k) => !keys.has(k))).toEqual([]);
  });

  it("every page loader calls a guard (A10)", () => {
    expect(loaders.length).toBeGreaterThanOrEqual(10);
    expect(loaders.length).toBe(loaderNames.length);
    expect(loaders.filter((e) => !GUARD_CALL.test(e.body)).map((e) => e.key)).toEqual([]);
  });

  it("every Fast Scan entry checks the switch and a sign-in guard", () => {
    const byKey = new Map([...all, ...loaders].map((e) => [e.key, e.body]));
    for (const key of FAST_SCAN_ENTRIES) {
      const body = byKey.get(key);
      expect(body, `${key} not found`).toBeDefined();
      expect(SWITCH_CALL.test(body!), `${key} does not check FAST_SCAN`).toBe(true);
      expect(GUARD_CALL.test(body!), `${key} has no sign-in guard`).toBe(true);
    }
  });

  it("every Fast Scan page checks the switch first, then its loader checks the switch, sign-in and ownership, in that order", () => {
    const byKey = new Map(loaders.map((e) => [e.key, e.body]));
    for (const [page, loader] of Object.entries(FAST_SCAN_PAGES)) {
      const body = stripComments(read(page));
      const first = body.search(/if \(!fastScanPagesOn\(\)\) notFound\(\);/);
      expect(first, `${page} does not check fastScanPagesOn`).toBeGreaterThan(-1);
      const call = body.search(new RegExp(`\\b${loader}\\(`));
      expect(call, `${page} does not call ${loader}`).toBeGreaterThan(first);
      const lb = byKey.get(`${LOADER_FILE}#${loader}`)!;
      const sw = lb.search(SWITCH_CALL);
      const guard = lb.search(GUARD_CALL);
      expect(sw, `${loader} checks the switch`).toBeGreaterThan(-1);
      expect(guard, `${loader} checks sign-in and ownership after the switch`).toBeGreaterThan(sw);
    }
    // every Fast Scan page file is in the list
    const pages = files.filter((f) => /^src\/app\/\(caregiver\)\/(scan|case\/\[id\]\/(questions|ready|scan))\/page\.tsx$/.test(f));
    expect(pages.sort()).toEqual(Object.keys(FAST_SCAN_PAGES).sort());
  });

  it("only the known places run the investigation, and the lock is inside it (A10)", () => {
    const callers = files.filter((f) => f !== "src/lib/pipeline.ts" && /\b(runInvestigation|resumeInvestigation)\s*\(/.test(stripComments(read(f))));
    expect(callers.sort()).toEqual([...INVESTIGATION_CALLERS].sort());
    const pipeline = read("src/lib/pipeline.ts");
    for (const fn of ["runInvestigation", "resumeInvestigation"]) {
      const body = pipeline.slice(pipeline.indexOf(`export async function ${fn}(`)).split("\n}\n")[0];
      expect(body, `${fn} checks the lock first`).toMatch(/load\([^)]*\);\s*assertAllowed\(run\.c\);/);
    }
  });

  it("every action and handler calls a guard or is PUBLIC", () => {
    const unguarded = all.filter((e) => !(e.key in PUBLIC) && !GUARD_CALL.test(e.body)).map((e) => e.key);
    expect(unguarded, `no guard (${GUARDS.join(", ")}) and not in PUBLIC`).toEqual([]);
  });
});
