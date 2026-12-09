-- Not yet applied to the live project. The owner applies this file on its own, never with `supabase db push` on the live project.
create index if not exists documents_case_id_idx on documents (case_id);
create index if not exists findings_case_id_idx on findings (case_id);
create index if not exists actions_case_id_idx on actions (case_id);
create index if not exists responses_case_id_idx on responses (case_id);
create index if not exists audit_events_case_id_idx on audit_events (case_id, id);
