-- Not yet applied to the live project. Apply this file on its own (dashboard SQL editor, or MCP apply_migration with name
-- `purchases`), never with `supabase db push` on the live project, and only with the owner's yes. Additive: two new
-- tables, their indexes and one function; nothing else changes.
--
-- purchases: one row per thing a person may use (a Fast Scan or a Case review). Stripe's client_reference_id and both
-- metadata fields carry `id`. No foreign key to cases: a purchase row outlives a deleted case. A free or open row is
-- written as `paid` with amount 0. refund_note records a partial refund (nothing is locked); fraud_warning_at records
-- Stripe's early fraud warning (nothing is refunded automatically).
create table if not exists purchases (id text primary key, account_id text not null, kind text not null check (kind in ('fast_scan', 'case_review')), source text not null check (source in ('free', 'open', 'stripe')), livemode boolean not null default false, status text not null check (status in ('pending', 'paid', 'expired', 'refunded', 'disputed', 'duplicate_paid')), intended_case_id text, case_id text, amount_cents bigint, currency text, promo text, stripe_checkout_session_id text, stripe_payment_intent_id text, hospital_ccn text, sheet_version text, refund_note text, created_at timestamptz not null default now(), expires_at timestamptz, paid_at timestamptz, used_at timestamptz, delivered_at timestamptz, fraud_warning_at timestamptz);

-- The unique rules carry every "exactly once": one row per Stripe session, one free row per account and kind, one paid
-- Case review per case, one scan per case.
create unique index if not exists purchases_one_per_session on purchases (stripe_checkout_session_id);
create unique index if not exists purchases_one_free on purchases (account_id, kind) where source = 'free';
create unique index if not exists purchases_one_case_review on purchases (case_id) where kind = 'case_review' and status in ('paid', 'disputed');
create unique index if not exists purchases_one_scan on purchases (case_id) where kind = 'fast_scan';
create index if not exists purchases_payment_intent on purchases (stripe_payment_intent_id);
create index if not exists purchases_account on purchases (account_id, created_at);

-- Stripe event ids already handled. Written by purchase_move in the same transaction as the move the event causes.
create table if not exists stripe_events (id text primary key, type text not null, received_at timestamptz not null default now());

-- Server only: the server uses the service-role key, which bypasses RLS. No policy, so a browser session reads nothing.
alter table purchases enable row level security;
alter table stripe_events enable row level security;

-- The one database function: the status move, used by the webhook (with the event id) and by the return page (without).
-- Each move is one conditional update whose WHERE names the statuses it may leave: pending to paid, expired or
-- duplicate_paid; paid to refunded or disputed; disputed to paid (a dispute won); duplicate_paid to refunded.
-- refund_partial and fraud_warning only note a field; any other move name (the app sends 'none') only records the event. A move the row's status does not allow changes nothing and
-- answers 'unchanged'. The event id is recorded in the same transaction; an id already recorded answers 'seen' and does
-- nothing. An unknown purchase raises P0002 and records nothing, so Stripe sends the event again. Claiming and releasing a
-- scan are single conditional updates in the store (src/lib/adapters/store/supabase.ts), not functions.
create or replace function purchase_move(p_id text, p_move text, p_event_id text default null, p_event_type text default null, p_fields jsonb default '{}'::jsonb)
 returns text
 language plpgsql
 set search_path = public
as $function$
declare
  result text := 'unchanged';
  v_at timestamptz := coalesce((p_fields->>'at')::timestamptz, now());
begin
  if p_event_id is not null and exists (select 1 from stripe_events where id = p_event_id) then
    return 'seen';
  end if;
  perform 1 from purchases where id = p_id;
  if not found then
    raise exception 'purchase % not found', p_id using errcode = 'P0002';
  end if;
  if p_move = 'paid' then
    begin
      update purchases set status = 'paid', paid_at = v_at, case_id = case when kind = 'case_review' then intended_case_id else case_id end,
        amount_cents = (p_fields->>'amount_cents')::bigint, currency = p_fields->>'currency', promo = p_fields->>'promo',
        stripe_payment_intent_id = p_fields->>'payment_intent_id'
        where id = p_id and status = 'pending';
      if found then result := 'moved'; end if;
    exception when unique_violation then
      -- a second Case review payment for a case already paid: kept for a manual refund, tied to no case
      update purchases set status = 'duplicate_paid', paid_at = v_at,
        amount_cents = (p_fields->>'amount_cents')::bigint, currency = p_fields->>'currency', promo = p_fields->>'promo',
        stripe_payment_intent_id = p_fields->>'payment_intent_id'
        where id = p_id and status = 'pending';
      if found then result := 'duplicate_paid'; end if;
    end;
  elsif p_move = 'expired' then
    update purchases set status = 'expired' where id = p_id and status = 'pending';
    if found then result := 'moved'; end if;
  elsif p_move = 'refunded' then
    update purchases set status = 'refunded' where id = p_id and status in ('paid', 'duplicate_paid');
    if found then result := 'moved'; end if;
  elsif p_move = 'disputed' then
    update purchases set status = 'disputed' where id = p_id and status = 'paid';
    if found then result := 'moved'; end if;
  elsif p_move = 'dispute_won' then
    update purchases set status = 'paid' where id = p_id and status = 'disputed';
    if found then result := 'moved'; end if;
  elsif p_move = 'refund_partial' then
    update purchases set refund_note = p_fields->>'refund_note' where id = p_id and status in ('paid', 'disputed', 'duplicate_paid');
    if found then result := 'moved'; end if;
  elsif p_move = 'fraud_warning' then
    update purchases set fraud_warning_at = v_at where id = p_id and fraud_warning_at is null;
    if found then result := 'moved'; end if;
  end if;
  if p_event_id is not null then
    insert into stripe_events (id, type) values (p_event_id, coalesce(p_event_type, p_move)) on conflict (id) do nothing;
  end if;
  return result;
end;
$function$;

revoke execute on function purchase_move(text, text, text, text, jsonb) from public, anon, authenticated;
