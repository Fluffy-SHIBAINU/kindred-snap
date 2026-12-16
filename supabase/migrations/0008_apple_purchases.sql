-- The iPhone app's Fast Scan bought with Apple in-app purchase. Additive: one column, one unique index, one table, and the
-- source check widened to allow 'apple' (every source 0004 allows stays allowed). No row, column or table is removed and
-- purchase_move is not changed. Postgres cannot widen a check in place, so the one statement drops 0004's check (named by
-- Postgres, purchases_source_check) and adds the wider one, as 0005 did for cases.state.
--
-- Not applied to the live project. Apply this file on its own (dashboard SQL editor, or MCP apply_migration with name
-- `apple_purchases`), never with `supabase db push` on the live project, and only with the owner's yes. It does not
-- depend on 0007.
alter table purchases drop constraint purchases_source_check, add constraint purchases_source_check check (source in ('free', 'open', 'stripe', 'apple'));

-- Apple's transaction id, from the transaction Apple signed. One row per transaction: the same transaction sent twice
-- pays once, and one already recorded for an account cannot be recorded for another.
alter table purchases add column if not exists apple_transaction_id text;
create unique index if not exists purchases_one_apple_transaction on purchases (apple_transaction_id);

-- App Store Server Notification ids (notificationUUID) already handled. Written after the notice's move; the moves are
-- idempotent, so a notice handled twice changes nothing more.
create table if not exists apple_notices (id text primary key, type text not null, received_at timestamptz not null default now());

-- Server only, as 0004's tables: no policy, so a browser session reads nothing.
alter table apple_notices enable row level security;
