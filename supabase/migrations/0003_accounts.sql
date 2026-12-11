-- Not yet applied to the live project. Apply this file on its own (dashboard SQL editor, or MCP apply_migration with name
-- `accounts`), never with `supabase db push` on the live project. Additive: one new table, nothing else changes.
-- One row per signed-in account. id is the `kindred:<sub>` string cases carry in owner_id (no foreign key: cases
-- may predate the row). email is the verified session's; name is the account's own, null when unset.
create table if not exists accounts (id text primary key, email text not null, name text, first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now());

-- Secured as cases is: the server reads and writes with the service-role key, which bypasses RLS, and a browser session
-- (publishable key) reads only its own row. No staff rule: is_staff() would be a second way to read every email.
alter table accounts enable row level security;
create policy accounts_self on accounts for select using (id = auth.uid()::text);
