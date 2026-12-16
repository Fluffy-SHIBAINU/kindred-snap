-- Bill photo reads (BILL_PHOTO), counted per account and UTC day so the two daily limits hold across servers: at most
-- BILL_PHOTO_READS_PER_ACCOUNT per account and BILL_PHOTO_READS_PER_DAY in all. A read counts when it is sent to Google.
-- Additive: one table, one function. Nothing from a bill is kept here: the account id, the day and a count.
--
-- Not applied to the live project. Apply this file on its own (dashboard SQL editor, or MCP apply_migration with name
-- `photo_reads`), never with `supabase db push` on the live project, and only with the owner's yes. Number 0007 is held
-- by another branch; this file does not depend on it.
create table if not exists photo_reads (day date not null, account_id text not null, reads int not null default 0 check (reads >= 0), primary key (day, account_id));

-- Server only: no policy, so a browser session reads nothing.
alter table photo_reads enable row level security;

-- Counts one read for the account on the day, only while the day's total is under p_total_max and the account's count is
-- under p_account_max: 'ok'; else 'total' or 'account' and nothing is written. One transaction-level lock per day makes
-- the check and the count one step, so two servers cannot both take the last read.
create or replace function photo_read_claim(p_account text, p_day date, p_account_max int, p_total_max int)
returns text
language plpgsql
as $function$
declare
  v_total int;
  v_mine int;
begin
  perform pg_advisory_xact_lock(hashtext('photo_reads:' || p_day::text));
  select coalesce(sum(reads), 0) into v_total from photo_reads where day = p_day;
  if v_total >= p_total_max then return 'total'; end if;
  select coalesce(max(reads), 0) into v_mine from photo_reads where day = p_day and account_id = p_account;
  if v_mine >= p_account_max then return 'account'; end if;
  insert into photo_reads (day, account_id, reads) values (p_day, p_account, 1)
    on conflict (day, account_id) do update set reads = photo_reads.reads + 1;
  return 'ok';
end;
$function$;

revoke execute on function photo_read_claim(text, date, int, int) from public, anon, authenticated;
