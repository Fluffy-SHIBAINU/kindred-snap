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
const GUARDS = ["caseAccess", "requireViewer", "signedOut", "requireStaff", "currentRole", "gated", "canOpenCase"];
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
  "src/app/app/signed-in/route.ts#GET": "issues a one-time sign-in code for the request's own verified session; no case is read",
};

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

  it("every action and handler calls a guard or is PUBLIC", () => {
    const unguarded = all.filter((e) => !(e.key in PUBLIC) && !GUARD_CALL.test(e.body)).map((e) => e.key);
    expect(unguarded, `no guard (${GUARDS.join(", ")}) and not in PUBLIC`).toEqual([]);
  });
});
