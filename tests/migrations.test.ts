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
