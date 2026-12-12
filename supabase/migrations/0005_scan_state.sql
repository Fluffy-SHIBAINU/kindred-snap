-- Fast Scan (PR 3a): two new case states, `scanned` (a stored scan answer) and `review_ready` (Case review, later).
-- Widens the check on cases.state and removes nothing: every state 0001 allows stays allowed. Postgres cannot widen a
-- check in place, so the one statement drops 0001's check (named by Postgres, cases_state_check) and adds the wider one.
-- Applied by hand with the owner's yes, never with `supabase db push`.
alter table cases drop constraint cases_state_check, add constraint cases_state_check check (state in ('created','reading','unreadable','needs_notice','connector_unavailable','comparing','needs_review','checking_assistance','drafting','ready_to_send','sent','responded','resolved','closed','scanned','review_ready'));
