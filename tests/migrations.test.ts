import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Text checks on the migration files (no database). 0002 is applied by hand on its own, never with
 * `supabase db push`, so it must stay a separate file holding only the five case_id indexes.
 */

const DIR = join(process.cwd(), "supabase", "migrations");
const read = (file: string) => (existsSync(join(DIR, file)) ? readFileSync(join(DIR, file), "utf8") : "");
const statements = (sql: string) =>
  sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").split(";").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);

const EXPECTED: [table: string, columns: string][] = [
  ["documents", "case_id"],
  ["findings", "case_id"],
  ["actions", "case_id"],
  ["responses", "case_id"],
  ["audit_events", "case_id, id"],
];

describe("0002_case_id_indexes.sql", () => {
  const sql = read("0002_case_id_indexes.sql");

  it("exists", () => expect(sql).not.toBe(""));

  it.each(EXPECTED)("indexes %s (%s)", (table, columns) => {
    const re = new RegExp(`^create index if not exists ${table}_\\w+ on ${table} \\(${columns}\\)$`, "i");
    expect(statements(sql).some((s) => re.test(s))).toBe(true);
  });

  it("has exactly five statements and no concurrently", () => {
    expect(statements(sql)).toHaveLength(5);
    expect(sql).not.toMatch(/concurrently/i);
  });
});

describe("0001_init.sql", () => {
  it("still creates no index, so 0002 is not folded into it", () => {
    expect(read("0001_init.sql")).not.toBe("");
    expect(read("0001_init.sql")).not.toMatch(/create\s+(unique\s+)?index/i);
  });
});

describe("0003_accounts.sql", () => {
  const sql = read("0003_accounts.sql");
  const body = statements(sql);

  it("adds the accounts table, row level security and the self-only read rule, and nothing else", () => {
    expect(body).toEqual([
      "create table if not exists accounts (id text primary key, email text not null, name text, first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now())",
      "alter table accounts enable row level security",
      "create policy accounts_self on accounts for select using (id = auth.uid()::text)",
    ]);
  });

  it("is additive: no drop, alter of another table, foreign key or staff rule", () => {
    const code = body.join(";\n");
    expect(code).not.toMatch(/\bdrop\b|\breferences\b|is_staff|\bgrant\b/i);
    expect(code.match(/alter table (\w+)/gi)).toEqual(["alter table accounts"]);
  });
});

describe("0004_purchases.sql", () => {
  const sql = read("0004_purchases.sql");
  // the function body is dollar-quoted and holds its own semicolons; it is checked on its own below
  const body = statements(sql.replace(/\$function\$[\s\S]*?\$function\$/g, "$function$"));
  const fn = sql.match(/\$function\$([\s\S]*?)\$function\$/)?.[1] ?? "";

  it("adds the two tables with row level security and no policy, so only the server reads them", () => {
    expect(body.filter((s) => /^create table/.test(s)).map((s) => s.match(/^create table if not exists (\w+)/)?.[1])).toEqual(["purchases", "stripe_events"]);
    expect(body).toContain("alter table purchases enable row level security");
    expect(body).toContain("alter table stripe_events enable row level security");
    expect(sql).not.toMatch(/create policy/i);
  });

  it("carries the four unique rules", () => {
    expect(body).toEqual(expect.arrayContaining([
      "create unique index if not exists purchases_one_per_session on purchases (stripe_checkout_session_id)",
      "create unique index if not exists purchases_one_free on purchases (account_id, kind) where source = 'free'",
      "create unique index if not exists purchases_one_case_review on purchases (case_id) where kind = 'case_review' and status in ('paid', 'disputed')",
      "create unique index if not exists purchases_one_scan on purchases (case_id) where kind = 'fast_scan'",
    ]));
  });

  it("is additive: no drop, no foreign key to cases, no change to another table", () => {
    const code = body.join(";\n");
    expect(code).not.toMatch(/\bdrop\b|\breferences\b|is_staff|\bgrant\b/i);
    expect(code.match(/alter table (\w+)/gi)).toEqual(["alter table purchases", "alter table stripe_events"]);
  });

  it("has one function, purchase_move, closed to browser roles", () => {
    expect(sql.match(/create or replace function (\w+)/gi)).toEqual(["create or replace function purchase_move"]);
    expect(body).toContain("revoke execute on function purchase_move(text, text, text, text, jsonb) from public, anon, authenticated");
  });

  it("makes each status move one conditional update naming the statuses it may leave", () => {
    const updates = [...fn.matchAll(/update purchases set ([\s\S]*?) where ([^;]*);/g)].map((m) => m[2].replace(/\s+/g, " ").trim());
    expect(updates).toEqual([
      "id = p_id and status = 'pending'",
      "id = p_id and status = 'pending'",
      "id = p_id and status = 'pending'",
      "id = p_id and status in ('paid', 'duplicate_paid')",
      "id = p_id and status = 'paid'",
      "id = p_id and status = 'disputed'",
      "id = p_id and status in ('paid', 'disputed', 'duplicate_paid')",
      "id = p_id and fraud_warning_at is null",
    ]);
    expect(fn).toMatch(/insert into stripe_events/);
    expect(fn).toMatch(/errcode = 'P0002'/);
  });
});

describe("0005_scan_state.sql", () => {
  const sql = read("0005_scan_state.sql");
  const body = statements(sql);
  const states = (s: string) => [...(s.match(/check \(state in \(([^)]*)\)\)/)?.[1] ?? "").matchAll(/'([^']*)'/g)].map((m) => m[1]);

  it("is one statement that replaces the check on cases.state, by the name Postgres gave 0001's check", () => {
    expect(body).toHaveLength(1);
    expect(body[0]).toMatch(/^alter table cases drop constraint cases_state_check, add constraint cases_state_check check \(state in \(/);
  });

  it("widens by scanned and review_ready and removes nothing", () => {
    const before = states(read("0001_init.sql"));
    expect(before.length).toBeGreaterThan(10);
    expect(states(body[0])).toEqual([...before, "scanned", "review_ready"]);
  });

  it("is otherwise additive: no table, column, row or other constraint is dropped or changed", () => {
    const code = body.join(";\n");
    expect(code.match(/\bdrop\b\s+\w+(\s+\w+)?/gi)).toEqual(["drop constraint cases_state_check"]);
    expect(code).not.toMatch(/\bdelete\b|\bupdate\b|\btruncate\b|\breferences\b|\bgrant\b|create policy/i);
    expect(code.match(/alter table (\w+)/gi)).toEqual(["alter table cases"]);
  });
});

describe("0006_free_per_mode.sql", () => {
  const sql = read("0006_free_per_mode.sql");
  const body = statements(sql);
  const free = (s: string) => s.match(/on purchases \(([^)]*)\) where (.*)$/);
  const old = statements(read("0004_purchases.sql").replace(/\$function\$[\s\S]*?\$function\$/g, "$function$")).find((s) => s.includes("purchases_one_free"))!;

  it("says at its top that it is an exception to the additive-only rule, and why", () => {
    expect(sql.split("\n")[0]).toMatch(/^-- NEEDS SHAWN'S YES: an exception to the additive-only rule/);
    expect(sql).toMatch(/no additive way/);
    expect(sql).toMatch(/cannot fail on rows already there/);
  });

  it("builds the per-mode index first, then removes the old one and gives the new one its name: three statements", () => {
    expect(body).toEqual([
      "create unique index if not exists purchases_one_free_per_mode on purchases (account_id, kind, livemode) where source = 'free'",
      "drop index if exists purchases_one_free",
      "alter index purchases_one_free_per_mode rename to purchases_one_free",
    ]);
  });

  it("is looser than 0004's index, so it cannot fail on rows that index allowed: the same predicate, 0004's columns plus livemode", () => {
    const [, oldCols, oldWhere] = free(old)!;
    const [, newCols, newWhere] = free(body[0])!;
    expect(newWhere).toBe(oldWhere);
    const cols = (s: string) => s.split(",").map((c) => c.trim());
    expect(cols(newCols)).toEqual([...cols(oldCols), "livemode"]);
  });

  it("removes nothing else: the old index is its one removal, and there is no delete, update, truncate, table change, grant or policy", () => {
    const code = body.join(";\n");
    expect(code.match(/\bdrop\b[^;]*/gi)).toEqual(["drop index if exists purchases_one_free"]);
    expect(code).not.toMatch(/\bdelete\b|\bupdate\b|\btruncate\b|alter table|\breferences\b|\bgrant\b|create policy/i);
  });
});
