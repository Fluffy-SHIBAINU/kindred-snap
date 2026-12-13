# Supabase

`migrations/0001_init.sql` is the schema for `STORE=supabase`: ten tables, row level security on every
one, `is_staff()`, read policies (owner or staff on cases and their child rows, staff only on resolutions
and audit events, audit insert-only) and the private storage bucket `documents`.

It is already applied to project `kdbqjygxyykdwpjmxyjh` (https://kdbqjygxyykdwpjmxyjh.supabase.co) as
migration `kindred_snap_init`. The file mirrors what is live; change both together.

## Apply to a new project

- Supabase MCP: `apply_migration` with name `kindred_snap_init` and 0001's contents as the query, then
  `apply_migration` with name `case_id_indexes` and 0002's contents, then `accounts` and 0003's contents, then
  `purchases` and 0004's contents.
- Supabase CLI, only for a new, empty project: `supabase link --project-ref <ref>` then `supabase db push` (reads every file in `supabase/migrations/`, 0001 to 0004 in order).
- Or paste 0001, 0002, 0003 and then 0004 into the dashboard SQL editor.

## 0002: case_id indexes

`migrations/0002_case_id_indexes.sql` adds indexes on `case_id` for documents, findings, actions,
responses and audit events. It was applied to the live project on 2026-12-09. Apply it on its own:
the dashboard SQL editor, or MCP `apply_migration` with name `case_id_indexes` and that file only. Never
with `supabase db push` on the live project: its history holds the MCP-recorded `kindred_snap_init`, which
has no matching local file.

## 0003: accounts

`migrations/0003_accounts.sql` adds one table, `accounts` (one row per signed-in account: `id` is the
`kindred:<sub>` string cases carry in `owner_id`, then `email`, `name`, `first_seen_at`, `last_seen_at`), with
row level security on and one read rule: a browser session reads only its own row. No staff rule and no
foreign key. It is not yet applied to the live project. Apply it on its own, before or with the merge that
ships it: the dashboard SQL editor, or MCP `apply_migration` with name `accounts` and that file only. Never
with `supabase db push` on the live project. Until it is applied, sign-in, Home, Account and cases work as
before; Account shows the email with an empty name, and saving a name says it could not be saved.

## 0004: purchases

`migrations/0004_purchases.sql` adds the payment ledger: table `purchases` (one row per Fast Scan or Case review a
person may use, with its Stripe session and payment ids, amount and status), table `stripe_events` (Stripe event ids
already handled), their unique rules (one row per Stripe session, one free row per account and kind, one paid Case
review per case, one scan per case), row level security on both with no policy (server only), and one function,
`purchase_move`, which makes a status move and records the Stripe event id in the same transaction. No foreign key to
`cases`: a purchase outlives a deleted case. It is not applied to the live project. Apply it on its own, only with the
owner's yes: the dashboard SQL editor, or MCP `apply_migration` with name `purchases` and that file only. Never with
`supabase db push` on the live project. Nothing reads or writes these tables until payments are switched on.

## 0006: one free scan per mode (needs the owner's yes: an exception to the additive-only rule)

`migrations/0006_free_per_mode.sql` replaces the unique index `purchases_one_free` (0004) with one of the same name on
`(account_id, kind, livemode)`: one free row per account, kind and mode, so a test-mode free scan on a preview does not
use up the account's live one. It removes no row, column or table, but it drops an index, which the additive-only rule
does not allow: there is no additive way, because the old index would still refuse the second mode's free row. The new
index is looser than the old, so building it cannot fail on rows already there. It is built under a temporary name
before the old one is dropped, then renamed. It is not applied to any hosted project. Apply it on its own, only with
the owner's yes: the dashboard SQL editor, or MCP `apply_migration` with name `free_per_mode` and that file only. Never
with `supabase db push` on the live project. Until it is applied, the live ledger keeps one free row per account and
kind, which is what live mode alone needs.

`config.toml` exists only for CI's `store-contract-supabase` job, which runs `supabase start` on the runner and applies
every migration in `migrations/` to a throwaway local database. It names no hosted project; do not `supabase link` this folder.

## Environment

```
STORE=supabase
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable key>     # sign-in and session cookies
SUPABASE_SERVICE_ROLE_KEY=<service role key>        # server only; the store uses it
```

The service-role key comes from the dashboard (Project Settings → API Keys). It bypasses RLS: keep it in
`.env.local` and the Vercel environment, never in a `NEXT_PUBLIC_` variable or client code. The store
checks access itself through `src/lib/server/authz.ts`.
