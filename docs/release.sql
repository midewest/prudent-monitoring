-- Brings a live database that has the commodity price rules (25 December 2026) up to this version of the app:
-- milestones, investee profiles, timelines, corrections, amendments, agreed prices, market prices from a second
-- source, exchange rates and price alerts. Apply it before deploying the app version that needs it.
--
-- It is one transaction: all of it is applied, or none. In the middle it runs supabase/schema.sql and
-- supabase/seed.sql exactly as they are, the same files every test runs. Both are safe to re-run: the first changes
-- rules, and the second fills in only the demo details that are missing.
-- Run it with psql, which finds those two files from this one's place.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '10s';
lock table public.organizations, public.profiles, public.transactions, public.milestones, public.monitoring_reports,
  public.evidence_files, public.repayments, public.risk_alerts, public.recommendations, public.commodity_prices, public.audit_log
  in access exclusive mode;

-- Check first: the right starting point. Then note every value of every record.
do $$ begin
  if to_regclass('public.exchange_rates') is not null or to_regprocedure('private.guard_milestone()') is not null then
    raise exception 'This has been applied already, in full or in part';
  end if;
  if to_regprocedure('private.guard_price()') is null then
    raise exception 'The commodity price rules are missing. Apply those first';
  end if;
  if exists (select from public.milestones) then
    raise exception 'A milestone is already saved. Look at it before going on';
  end if;
end $$;
create temp view saved_now as
  select 'organizations' as kind, id::text, to_jsonb(r) as record from public.organizations r
  union all select 'profiles', id::text, to_jsonb(r) from public.profiles r
  union all select 'transactions', id::text, to_jsonb(r) from public.transactions r
  union all select 'monitoring_reports', id::text, to_jsonb(r) from public.monitoring_reports r
  union all select 'evidence_files', id::text, to_jsonb(r) from public.evidence_files r
  union all select 'repayments', id::text, to_jsonb(r) from public.repayments r
  union all select 'risk_alerts', id::text, to_jsonb(r) from public.risk_alerts r
  union all select 'recommendations', id::text, to_jsonb(r) from public.recommendations r
  union all select 'commodity_prices', id::text, to_jsonb(r) from public.commodity_prices r
  union all select 'audit_log', id::text, to_jsonb(r) from public.audit_log r;
create temp table saved_before on commit drop as select * from saved_now;
drop view saved_now;

\ir ../supabase/schema.sql
\ir ../supabase/seed.sql

-- Check last: every record is still there with every value it had, and the only new ones are milestones and the
-- audit entries for what was filled in.
do $$
declare v_changed int; v_new text;
begin
  create temp table saved_after on commit drop as
    select 'organizations' as kind, id::text, to_jsonb(r) as record from public.organizations r
    union all select 'profiles', id::text, to_jsonb(r) from public.profiles r
    union all select 'transactions', id::text, to_jsonb(r) from public.transactions r
    union all select 'monitoring_reports', id::text, to_jsonb(r) from public.monitoring_reports r
    union all select 'evidence_files', id::text, to_jsonb(r) from public.evidence_files r
    union all select 'repayments', id::text, to_jsonb(r) from public.repayments r
    union all select 'risk_alerts', id::text, to_jsonb(r) from public.risk_alerts r
    union all select 'recommendations', id::text, to_jsonb(r) from public.recommendations r
    union all select 'commodity_prices', id::text, to_jsonb(r) from public.commodity_prices r
    union all select 'audit_log', id::text, to_jsonb(r) from public.audit_log r;
  select count(*) into v_changed from pg_temp.saved_before b
    where not exists (select from pg_temp.saved_after a where a.kind = b.kind and a.id = b.id and a.record @> b.record);
  if v_changed > 0 then
    raise exception '% saved records would change. Nothing has been applied', v_changed;
  end if;
  select string_agg(distinct a.kind, ', ') into v_new from pg_temp.saved_after a
    where a.kind <> 'audit_log' and not exists (select from pg_temp.saved_before b where b.kind = a.kind and b.id = a.id);
  if v_new is not null then
    raise exception 'Records would be added that should already be there: %. Nothing has been applied', v_new;
  end if;
  if (select count(*) from public.milestones) <> 11 or exists (select from public.exchange_rates) then
    raise exception 'The demo milestones are not as expected. Nothing has been applied';
  end if;
end $$;
commit;
