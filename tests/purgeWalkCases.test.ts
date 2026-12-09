import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Text checks on supabase/maintenance/purge_walk_cases.sql. Nothing here runs the SQL: the file is run by hand in the
 * Supabase SQL editor. The checks make sure every delete is bounded by the doomed set (walk ids older than 7 days).
 */

const FILE = join(process.cwd(), "supabase", "maintenance", "purge_walk_cases.sql");
const SQL = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
const PATTERN = "^walk-[A-Za-z0-9]{6}$";
const CUTOFF = "interval '7 days'";
const DOOMED = "walk_purge_doomed";
const DOOMED_WHERE = `where id ~ '${PATTERN}' and updated_at < now() - ${CUTOFF}`;

/** Statements without `--` comments, whitespace collapsed. */
const statements = (sql: string) =>
  sql.split("\n").map((l) => l.replace(/--.*$/, "")).join("\n").split(";").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);

/** Every problem with the purge script; an empty list means it passes. */
function problems(sql: string): string[] {
  const out: string[] = [];
  if (sql.trim() === "") return ["the file is missing or empty"];
  if (/drop|truncate/i.test(sql)) out.push("the file mentions drop or truncate");
  const st = statements(sql);
  const at = (re: RegExp) => st.map((s, i) => (re.test(s) ? i : -1)).filter((i) => i >= 0);
  const begins = at(/^begin$/i);
  const commits = at(/^commit$/i);
  if (begins.length !== 1 || commits.length !== 1 || begins[0] > commits[0]) return [...out, "there is not exactly one begin ... commit"];
  const [begin, commit] = [begins[0], commits[0]];

  const preview = st.findIndex((s) => /^(with|select)\b/i.test(s));
  if (preview < 0 || preview > begin) out.push("the preview select does not come before begin");
  else if (!st[preview].includes(DOOMED_WHERE)) out.push("the preview does not use the pattern and the cutoff");

  const defs = at(new RegExp(`^insert into ${DOOMED}\\b`, "i"));
  if (defs.length !== 1 || defs[0] < begin || defs[0] > commit) out.push("the doomed set is not filled once inside the transaction");
  else if (!st[defs[0]].includes(`select id from cases ${DOOMED_WHERE}`)) out.push("the doomed set does not carry the pattern and the cutoff");

  const deletes = at(/^delete from\b/i);
  const bounded = new RegExp(`^delete from (\\w+) where [\\w ' |]+ in \\(select [\\w ' |]+ from ${DOOMED}\\)$`, "i");
  for (const i of deletes) {
    if (i < begin || i > commit) out.push(`a delete runs outside the transaction: ${st[i]}`);
    if (!bounded.test(st[i]) || (defs.length && i < defs[0])) out.push(`a delete is not limited by the doomed set: ${st[i]}`);
  }
  const tables = deletes.map((i) => bounded.exec(st[i])?.[1]);
  if (tables.join(",") !== "audit_events,meta,cases") out.push(`deletes run in the order ${tables.join(",")}, not audit_events,meta,cases`);
  return out;
}

describe("supabase/maintenance/purge_walk_cases.sql", () => {
  it("passes every check", () => expect(problems(SQL)).toEqual([]));

  it("uses the same walk id pattern as src/lib/server/walk.ts", () => {
    const walk = readFileSync(join(process.cwd(), "src", "lib", "server", "walk.ts"), "utf8");
    expect(/const WALK_ID = \/(.+)\/;/.exec(walk)?.[1]).toBe(PATTERN);
    expect(SQL).toContain(`'${PATTERN}'`);
  });

  it("limits the deletes to walk_lock_ meta keys of doomed ids", () => {
    expect(statements(SQL)).toContain(`delete from meta where key in (select 'walk_lock_' || id from ${DOOMED})`);
  });

  it("rejects a copy whose doomed set has lost the pattern", () => {
    const def = SQL.indexOf(`insert into ${DOOMED}`);
    expect(def).toBeGreaterThan(0);
    const loose = SQL.slice(0, def) + SQL.slice(def).replace(`id ~ '${PATTERN}' and `, "");
    expect(loose).not.toBe(SQL);
    expect(problems(loose)).toEqual(["the doomed set does not carry the pattern and the cutoff"]);
  });

  it("rejects a copy with an unbounded delete or a truncate", () => {
    expect(problems(SQL.replace("commit;", "delete from cases;\ncommit;"))).not.toEqual([]);
    expect(problems(SQL + "\ntruncate meta;\n")).not.toEqual([]);
  });
});
