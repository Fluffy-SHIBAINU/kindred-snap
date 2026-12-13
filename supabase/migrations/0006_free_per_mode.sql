-- NEEDS SHAWN'S YES: an exception to the additive-only rule. This file drops one index, purchases_one_free (0004), and
-- puts back an index of the same name that also holds livemode: one free row per account, kind and mode, not per
-- account and kind. No row, column or table is removed or changed; only the unique rule is replaced.
--
-- Why there is no additive way: a unique index can only be loosened by removing it. Adding the per-mode index beside the
-- old one would change nothing, because the old one still refuses the second mode's free row (a test-mode free scan on
-- a preview would use up the account's live free scan, plan §2.5).
--
-- Why it cannot fail on rows already there: the new index is looser than the old. Every set of rows the old index
-- allowed (at most one free row per account and kind) has at most one per account, kind and mode too.
--
-- The new index is built under a temporary name before the old one is dropped, then renamed, so there is no moment
-- with no unique rule on free rows even if the three statements do not run in one transaction.
--
-- Not applied to the live project. Apply this file on its own (dashboard SQL editor, or MCP apply_migration with name
-- `free_per_mode`), never with `supabase db push` on the live project, and only with the owner's yes.
create unique index if not exists purchases_one_free_per_mode on purchases (account_id, kind, livemode) where source = 'free';
drop index if exists purchases_one_free;
alter index purchases_one_free_per_mode rename to purchases_one_free;
