-- Purge of old walk cases. Run by hand in the Supabase SQL editor; never by `supabase db push`
-- (this file is outside supabase/migrations on purpose).
--
-- A walk case is the synthetic demo case made for each "Use the demo bill" visit: its id matches
-- ^walk-[A-Za-z0-9]{6}$ (WALK_ID in src/lib/server/walk.ts). This script deletes the walk cases whose
-- updated_at is more than 7 days old, together with:
--   * their documents, findings, actions, consents, responses and resolutions (removed by the
--     on delete cascade foreign keys on cases);
--   * their audit_events rows (audit_events has no foreign key, so they are deleted explicitly);
--   * their walk_lock_<id> keys in meta.
-- The audit rows of these synthetic walk cases go too, by the decision of 2026-12-09: an exception to
-- "the audit log is kept" that applies to walk cases only. No other case is touched. A returning
-- visitor is unaffected: the app rebuilds a missing walk case for its viewer.
--
-- How to run:
--   1. Select the preview below and run it alone. It changes nothing and prints the counts the
--      transaction would delete.
--   2. Then select the transaction (from begin to the end of the file) and run it.

-- 1. Preview: the same conditions as the transaction below.
with doomed as (
  select id from cases where id ~ '^walk-[A-Za-z0-9]{6}$' and updated_at < now() - interval '7 days'
)
select
  (select count(*) from doomed) as walk_cases,
  (select count(*) from documents where case_id in (select id from doomed)) as documents,
  (select count(*) from audit_events where case_id in (select id from doomed)) as audit_events,
  (select count(*) from meta where key in (select 'walk_lock_' || id from doomed)) as walk_lock_keys;

-- 2. The purge, in one transaction. Every delete is limited to the ids in walk_purge_doomed.
begin;

create temporary table if not exists walk_purge_doomed (id text primary key) on commit delete rows;

insert into walk_purge_doomed (id)
  select id from cases where id ~ '^walk-[A-Za-z0-9]{6}$' and updated_at < now() - interval '7 days';

delete from audit_events where case_id in (select id from walk_purge_doomed);
delete from meta where key in (select 'walk_lock_' || id from walk_purge_doomed);
-- The cascade removes documents, findings, actions, consents, responses and resolutions.
delete from cases where id in (select id from walk_purge_doomed);

commit;
