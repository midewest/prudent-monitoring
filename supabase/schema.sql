-- Prudent Monitoring — schema, access control and business rules.
-- Apply in the Supabase SQL editor, in this order: schema.sql, storage-policies.sql, seed.sql.
-- Safe to re-run.
--
-- Three layers, each doing one job:
--   1. GRANTs    — which tables/columns a role can touch at all (never rely on Supabase defaults).
--   2. RLS       — which rows a signed-in user can see or change.
--   3. Functions — state changes with rules (verify, publish, repay). Clients cannot do these any
--                  other way, because layer 1 withholds the columns/tables involved.
-- Side effects (alerts, audit) are triggers, so they commit or roll back with the change itself.
--
-- The app uses the authenticated client (user JWT) so RLS is live. The service role is for two things
-- only: seeding users, and the server saving market prices it fetched itself.

-- ========================= Extensions / schemas =========================
create extension if not exists pgcrypto;

-- Internal functions. Not exposed by the Data API; no client role has USAGE on it.
create schema if not exists private;
revoke all on schema private from public;

-- ========================= Enums =========================
do $$ begin
  create type public.user_role as enum ('prudent','investor','investee');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.org_type as enum ('investor','investee');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.report_status as enum ('draft','verified','published');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.alert_status as enum ('open','mitigated');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.alert_severity as enum ('low','medium','high');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.recommendation_status as enum ('open','in_progress','done','withdrawn');
exception when duplicate_object then null; end $$;

-- ========================= Tables =========================
-- created_by / uploaded_by / recorded_by default to auth.uid() and are never client-writable,
-- so attribution cannot be spoofed.
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type public.org_type not null,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null,
  org_id uuid references public.organizations(id),
  full_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  investee_org_id uuid not null references public.organizations(id),
  investor_org_id uuid not null references public.organizations(id),
  commodity text not null,
  capital_deployed numeric(18,2) not null check (capital_deployed >= 0),
  expected_volume numeric(18,3) check (expected_volume > 0),
  actual_volume numeric(18,3) check (actual_volume >= 0),  -- VERIFIED volume only; set by publish_report()
  verified_report_id uuid,                                 -- the published report actual_volume came from
  unit text not null default 'MT',
  deviation_threshold_pct numeric(5,2) not null default 10
    check (deviation_threshold_pct between 0 and 100),
  -- Portfolio totals sum across transactions, so a second currency would silently corrupt them.
  currency text not null default 'NGN' check (currency = 'NGN'),
  created_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  -- A verified volume cannot exist without the report that verified it.
  constraint tx_volume_has_report check ((actual_volume is null) = (verified_report_id is null))
);
-- The investor must be an investor organisation and the investee an investee one. Each foreign key
-- pairs the chosen id with a fixed type, so no role can assign the wrong kind of organisation, or
-- change the type of one that is already in use.
create unique index if not exists uq_organizations_id_type on public.organizations(id, type);
alter table public.transactions
  add column if not exists investor_type public.org_type generated always as ('investor'::public.org_type) stored,
  add column if not exists investee_type public.org_type generated always as ('investee'::public.org_type) stored;
do $$ begin
  alter table public.transactions add constraint tx_investor_is_investor
    foreign key (investor_org_id, investor_type) references public.organizations(id, type);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.transactions add constraint tx_investee_is_investee
    foreign key (investee_org_id, investee_type) references public.organizations(id, type);
exception when duplicate_object then null; end $$;
create index if not exists idx_tx_investor on public.transactions(investor_org_id);
create index if not exists idx_tx_investee on public.transactions(investee_org_id);

create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  title text not null,
  due_date date,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);
create index if not exists idx_milestones_tx on public.milestones(transaction_id);

create table if not exists public.monitoring_reports (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  status public.report_status not null default 'draft',
  summary text,
  findings text,
  reported_volume numeric(18,3) check (reported_volume >= 0),  -- unverified until published
  created_by uuid default auth.uid() references public.profiles(id),
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  published_by uuid references public.profiles(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_reports_tx on public.monitoring_reports(transaction_id);
-- Lets an alert or recommendation prove that its report is about the same transaction.
create unique index if not exists uq_reports_id_tx on public.monitoring_reports(id, transaction_id);

do $$ begin
  alter table public.transactions add constraint tx_verified_report_fk
    foreign key (verified_report_id) references public.monitoring_reports(id);
exception when duplicate_object then null; end $$;

create table if not exists public.evidence_files (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.monitoring_reports(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  file_type text,
  uploaded_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  -- Files live at <report_id>/<file>; storage-policies.sql relies on this.
  constraint evidence_path_matches_report check (storage_path like report_id::text || '/%')
);
create index if not exists idx_evidence_report on public.evidence_files(report_id);

create table if not exists public.repayments (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  amount numeric(18,2) not null,
  currency text not null default 'NGN',
  idempotency_key uuid not null unique,  -- one per form; a repeated submission records nothing new
  recorded_by uuid default auth.uid() references public.profiles(id),
  recorded_at timestamptz not null default now()
);
create index if not exists idx_repay_tx on public.repayments(transaction_id);
-- A repayment recorded by mistake is reversed, never edited: a second entry names the first, takes the
-- same amount back out and says why. What has been repaid is still the plain sum of the entries.
alter table public.repayments
  add column if not exists reverses_id uuid,
  add column if not exists reason text,
  alter column recorded_at set default clock_timestamp();  -- the order they took effect in, not the order they were sent
alter table public.repayments drop constraint if exists repayments_amount_check;
do $$ begin
  alter table public.repayments add constraint repayment_or_reversal check (
    case when reverses_id is null then amount > 0 and reason is null
         else amount < 0 and coalesce(reason ~ '\S', false) end);
exception when duplicate_object then null; end $$;
create unique index if not exists uq_repayments_id_tx on public.repayments(id, transaction_id);
do $$ begin
  alter table public.repayments add constraint reversal_on_same_tx
    foreign key (reverses_id, transaction_id) references public.repayments(id, transaction_id);
exception when duplicate_object then null; end $$;
create unique index if not exists uq_reversed_once on public.repayments(reverses_id);

create table if not exists public.risk_alerts (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  severity public.alert_severity not null default 'high',
  title text not null,
  detail text not null,
  is_verified boolean not null default false,  -- only verified alerts reach investors
  status public.alert_status not null default 'open',
  auto_generated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_alerts_tx on public.risk_alerts(transaction_id);
-- At most one open automatic alert per transaction. This is what makes generation idempotent.
create unique index if not exists uq_open_auto_alert on public.risk_alerts(transaction_id)
  where auto_generated and status = 'open'::public.alert_status;
-- The figures behind an automatic alert: volumes of goods, never money. An open alert is kept in step
-- with its transaction; a closed one keeps the figures it closed on, and says why it closed.
alter table public.risk_alerts
  add column if not exists report_id uuid,                    -- the published report behind actual_volume
  add column if not exists expected_volume numeric(18,3) check (expected_volume > 0),
  add column if not exists actual_volume numeric(18,3) check (actual_volume >= 0),
  add column if not exists unit text,
  add column if not exists threshold_pct numeric(5,2),
  add column if not exists deviation_pct numeric
    generated always as (round((expected_volume - actual_volume) / expected_volume * 100, 6)) stored,
  add column if not exists resolved_at timestamptz,
  add column if not exists resolution text;
do $$ begin
  alter table public.risk_alerts add constraint alert_report_on_same_tx
    foreign key (report_id, transaction_id) references public.monitoring_reports(id, transaction_id);
exception when duplicate_object then null; end $$;
-- Alerts raised before these columns existed. An open one always describes its transaction as it is.
update public.risk_alerts a
  set report_id = t.verified_report_id, expected_volume = t.expected_volume, actual_volume = t.actual_volume,
      unit = t.unit, threshold_pct = t.deviation_threshold_pct
  from public.transactions t
  where t.id = a.transaction_id and a.auto_generated and a.status = 'open' and a.report_id is null;
do $$ begin
  alter table public.risk_alerts add constraint alert_shows_its_figures check (
    not auto_generated
    or (num_nulls(report_id, expected_volume, actual_volume, unit, threshold_pct) = 0
        and (status <> 'open' or (expected_volume - actual_volume) * 100 > threshold_pct * expected_volume)));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.risk_alerts add constraint alert_closed_with_reason check (
    num_nulls(resolved_at, resolution) = case status when 'open' then 2 else 0 end);
exception when duplicate_object then null; end $$;

create table if not exists public.recommendations (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  text text not null,
  created_by uuid default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists idx_recs_tx on public.recommendations(transaction_id);
-- Each follows from the findings of one report on the same transaction, and has a status to track.
alter table public.recommendations
  add column if not exists report_id uuid not null,
  add column if not exists status public.recommendation_status not null default 'open',
  add column if not exists status_by uuid references public.profiles(id),  -- null until it first changes
  add column if not exists status_at timestamptz not null default now();
do $$ begin
  alter table public.recommendations add constraint rec_report_on_same_tx
    foreign key (report_id, transaction_id) references public.monitoring_reports(id, transaction_id);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.recommendations add constraint rec_has_text check (text ~ '\S');
exception when duplicate_object then null; end $$;
create index if not exists idx_recs_report on public.recommendations(report_id);

create table if not exists public.commodity_prices (
  id uuid primary key default gen_random_uuid(),
  commodity text not null,
  price numeric(18,4) not null,
  currency text not null,
  unit text not null,
  source text not null,
  is_simulated boolean not null default false,
  observed_at timestamptz not null,
  fetched_at timestamptz not null default now()
);
create index if not exists idx_prices_commodity on public.commodity_prices(commodity, observed_at desc);
-- Where a real figure came from. observed_at is the first day of the month it covers, in UTC.
alter table public.commodity_prices
  add column if not exists series_code    text,           -- the exact Eurostat series
  add column if not exists description    text,           -- what it measures, in the words used when it was saved
  add column if not exists source_url     text,           -- the request that returned it
  add column if not exists published_at   timestamptz,    -- the Eurostat release it came from
  add column if not exists trade_value    numeric(18,2),  -- as published, in euros
  add column if not exists trade_quantity numeric(18,3),  -- as published, in units of 100 kg
  -- Two separate checks. Neither hides the other, and neither discards anything.
  add column if not exists change_pct     numeric(14,4),  -- against the figure before it, in the same release
  add column if not exists implausible    boolean not null default false,  -- outside the expected range: held back
  add column if not exists unusual_move   boolean not null default false,  -- a large change: shown, and flagged
  add column if not exists review_decision text check (review_decision in ('accepted', 'rejected')),
  add column if not exists reviewed_at    timestamptz,
  -- Taken off display. Unlike a rejection, this doesn't say the figure is wrong.
  add column if not exists withdrawn_at   timestamptz;
-- Real, not withdrawn, and either nothing held it back or a person accepted it. This is what investors and
-- investees may see.
alter table public.commodity_prices add column if not exists is_published boolean
  generated always as (not is_simulated and withdrawn_at is null and coalesce(review_decision = 'accepted', not implausible)) stored;
do $$ begin
  -- A made-up price can never carry a source, and a real one can never lack it.
  alter table public.commodity_prices add constraint price_has_its_source check (
    case when is_simulated
      then num_nonnulls(series_code, description, source_url, published_at, trade_value, trade_quantity, change_pct, review_decision, withdrawn_at) = 0
           and not implausible and not unusual_move
      else num_nulls(series_code, description, source_url, published_at, trade_value, trade_quantity) = 0 end);
exception when duplicate_object then null; end $$;
do $$ begin
  -- NaN counts as larger than Infinity, so "less than Infinity" refuses both.
  alter table public.commodity_prices add constraint price_is_the_published_figure check (is_simulated or (
    trade_value > 0 and trade_value < 'Infinity' and trade_quantity > 0 and trade_quantity < 'Infinity'
    and price > 0 and price = round(trade_value / (trade_quantity / 10), 4)  -- 10 units of 100 kg to the tonne
    and currency = 'EUR' and unit = 'MT'
    and observed_at at time zone 'UTC' = date_trunc('month', observed_at at time zone 'UTC')
    and published_at at time zone 'UTC' >= (observed_at at time zone 'UTC') + interval '1 month'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.commodity_prices add constraint price_review_is_complete check (
    num_nonnulls(review_decision, reviewed_at) in (0, 2) and (review_decision is null or implausible or unusual_move));
exception when duplicate_object then null; end $$;
-- One row for each month in each release. A revision is a new row beside the old one.
create unique index if not exists idx_prices_release on public.commodity_prices(series_code, observed_at, published_at)
  where not is_simulated;

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),  -- null when no user was signed in (see actor_role)
  actor_role text not null,                      -- authenticated / service_role / database login
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists idx_audit_entity on public.audit_log(entity_type, entity_id, created_at);

-- Postgres numerics allow NaN, which counts as larger than every number, so it would pass a
-- "greater than zero" check and then defeat every comparison made with it.
do $$
declare v_table text; v_column text;
begin
  for v_table, v_column in values ('transactions','capital_deployed'), ('transactions','expected_volume'),
                                  ('monitoring_reports','reported_volume'), ('repayments','amount') loop
    begin
      execute format('alter table public.%I add constraint %I check (%I < ''Infinity'')',
                     v_table, v_table || '_' || v_column || '_is_a_number', v_column);
    exception when duplicate_object then null; end;
  end loop;
end $$;

-- ========================= RLS helper functions =========================
-- SECURITY DEFINER so they can read profiles/transactions without recursing into RLS.
-- Empty search_path forces fully-qualified names. Supabase grants EXECUTE to anon by default on
-- functions in public, so it is revoked by name, not just from PUBLIC.
create or replace function public.auth_role()
returns public.user_role
language sql stable security definer set search_path = ''
as $fn$ select role from public.profiles where id = (select auth.uid()) $fn$;

create or replace function public.auth_org()
returns uuid
language sql stable security definer set search_path = ''
as $fn$ select org_id from public.profiles where id = (select auth.uid()) $fn$;

-- Is this transaction visible to the current user?
create or replace function public.can_see_tx(p_tx uuid)
returns boolean language sql stable security definer set search_path = ''
as $fn$
  select exists (
    select 1 from public.transactions t where t.id = p_tx and (
      public.auth_role() = 'prudent'
      or (public.auth_role() = 'investor' and t.investor_org_id = public.auth_org())
      or (public.auth_role() = 'investee' and t.investee_org_id = public.auth_org())
    )
  )
$fn$;

-- Is this organisation visible to the current user? Your own, plus — for investors only — the
-- investees on your own transactions. Investees are not shown who their investor is.
create or replace function public.can_see_org(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $fn$
  select coalesce(
    public.auth_role() = 'prudent'
    or p_org = public.auth_org()
    or (public.auth_role() = 'investor' and exists (
      select 1 from public.transactions t
      where t.investee_org_id = p_org and t.investor_org_id = public.auth_org()
    )), false)
$fn$;

-- Outstanding principal: deployed less everything repaid. Worked out each time and never stored, so it
-- cannot drift from the repayments. This is the database's one definition of it, and what the app checks
-- its own arithmetic against. It runs as the caller, so row-level security applies.
create or replace function public.outstanding_principal(t public.transactions)
returns numeric language sql stable set search_path = ''
as $fn$
  select t.capital_deployed
    - coalesce((select sum(r.amount) from public.repayments r where r.transaction_id = t.id), 0)
$fn$;

create or replace function private.require_prudent()
returns void language plpgsql stable security definer set search_path = ''
as $fn$
begin
  if public.auth_role() is distinct from 'prudent'::public.user_role then
    raise exception 'only prudent may perform this action' using errcode = 'insufficient_privilege';
  end if;
end $fn$;

-- ========================= Report lifecycle =========================
-- draft -> verified -> published. Content is editable only in draft: if a verified report could be
-- edited, the number published would not be the number verified. This trigger binds every role.
create or replace function private.guard_report()
returns trigger language plpgsql set search_path = ''
as $fn$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'reports must be created as draft';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'only draft reports can be deleted';
    end if;
    return old;
  end if;

  if old.status = 'published' then
    raise exception 'published reports cannot be changed; publish a new report instead';
  end if;
  if new.transaction_id <> old.transaction_id then
    raise exception 'a report cannot be moved to another transaction';
  end if;
  if old.status = 'verified'
     and (new.summary, new.findings, new.reported_volume)
         is distinct from (old.summary, old.findings, old.reported_volume) then
    raise exception 'verified reports cannot be edited; reopen the report first';
  end if;
  if new.status <> old.status
     and (old.status, new.status) not in (('draft','verified'), ('verified','published'), ('verified','draft')) then
    raise exception 'invalid report status change: % to %', old.status, new.status;
  end if;

  -- Also the version that verify and publish check, so it always moves forward: two changes in the same
  -- clock tick, or a clock set back, must never leave a changed report looking like the one reviewed.
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end $fn$;

drop trigger if exists trg_guard_report on public.monitoring_reports;
create trigger trg_guard_report before insert or update or delete on public.monitoring_reports
  for each row execute function private.guard_report();

-- Evidence is part of what gets verified. The policies allow changes only on a draft, but they read
-- the status before the change; this waits for any verification in progress and checks again. It also
-- counts as a change to the report, so nobody verifies evidence they have not seen.
create or replace function private.guard_evidence()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_report uuid := coalesce(new.report_id, old.report_id); v_status public.report_status;
begin
  select status into v_status from public.monitoring_reports where id = v_report for no key update;
  if not found then
    return null;  -- the draft is being deleted, and its evidence with it
  end if;
  if v_status <> 'draft' then
    raise exception 'evidence can only change while its report is a draft';
  end if;
  update public.monitoring_reports set updated_at = clock_timestamp() where id = v_report;
  return null;
end $fn$;

drop trigger if exists trg_guard_evidence on public.evidence_files;
create trigger trg_guard_evidence after insert or update or delete on public.evidence_files
  for each row execute function private.guard_evidence();

-- Verifying and publishing take the updated_at of the version the reviewer was looking at, and refuse
-- if the report or its evidence has changed since. PT409 is how the app recognises that case.
drop function if exists public.verify_report(uuid);
drop function if exists public.publish_report(uuid);

create or replace function private.lock_report(
  p_report_id uuid, p_status public.report_status, p_seen_updated_at timestamptz, p_wrong_status text)
returns public.monitoring_reports language plpgsql security definer set search_path = ''
as $fn$
declare
  v_report public.monitoring_reports;
begin
  select * into v_report from public.monitoring_reports where id = p_report_id for no key update;
  if not found or v_report.status <> p_status then
    raise exception '%', p_wrong_status;
  end if;
  if v_report.updated_at is distinct from p_seen_updated_at then
    raise exception 'the report changed after it was opened; review it again' using errcode = 'PT409';
  end if;
  return v_report;
end $fn$;

create or replace function public.verify_report(p_report_id uuid, p_seen_updated_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $fn$
begin
  perform private.require_prudent();
  perform private.lock_report(p_report_id, 'draft', p_seen_updated_at, 'report not found or not a draft');
  if exists (
    select 1 from public.evidence_files e where e.report_id = p_report_id and not exists (
      select 1 from storage.objects o where o.bucket_id = 'evidence' and o.name = e.storage_path)
  ) then
    raise exception 'an evidence file is missing from storage' using errcode = 'PT422';
  end if;
  update public.monitoring_reports
    set status = 'verified', verified_by = (select auth.uid()), verified_at = clock_timestamp()
    where id = p_report_id;
end $fn$;

-- Send a verified (not yet published) report back to draft so it can be corrected.
create or replace function public.reopen_report(p_report_id uuid)
returns void language plpgsql security definer set search_path = ''
as $fn$
begin
  perform private.require_prudent();
  update public.monitoring_reports
    set status = 'draft', verified_by = null, verified_at = null
    where id = p_report_id and status = 'verified';
  if not found then
    raise exception 'report not found or not awaiting publication';
  end if;
end $fn$;

-- One database transaction: status, verified volume, risk alert (trigger) and audit rows (triggers).
-- Either all of it happens or none of it does. This is the only way a verified volume is ever set.
create or replace function public.publish_report(p_report_id uuid, p_seen_updated_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  v_report public.monitoring_reports;
begin
  perform private.require_prudent();
  -- Publications on one transaction happen one at a time, so the volume shown is always the one from
  -- the report published last.
  perform 1 from public.transactions
    where id = (select transaction_id from public.monitoring_reports where id = p_report_id)
    for no key update;
  v_report := private.lock_report(p_report_id, 'verified', p_seen_updated_at, 'report not found or not verified');

  update public.monitoring_reports
    set status = 'published', published_by = (select auth.uid()), published_at = clock_timestamp()
    where id = p_report_id;
  if v_report.reported_volume is not null then
    update public.transactions
      set actual_volume = v_report.reported_volume, verified_report_id = p_report_id
      where id = v_report.transaction_id;
  end if;
end $fn$;

-- The boundary itself, for every role and every code path: a verified volume must be the exact figure
-- in a published report on the same transaction. Published reports never change, so it stays true.
create or replace function private.guard_verified_volume()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  if new.verified_report_id is not null and not exists (
    select 1 from public.monitoring_reports r
    where r.id = new.verified_report_id and r.transaction_id = new.id
      and r.status = 'published' and r.reported_volume = new.actual_volume
  ) then
    raise exception 'a verified volume must be the figure in a published report on the same transaction';
  end if;
  return new;
end $fn$;

drop trigger if exists trg_guard_verified_volume on public.transactions;
create trigger trg_guard_verified_volume
  before insert or update of id, actual_volume, verified_report_id on public.transactions
  for each row execute function private.guard_verified_volume();

-- ========================= Risk alerts =========================
-- Runs whenever a verified measurement, expectation or threshold changes, inside the same database
-- transaction. Opens or refreshes the single open alert on a breach, and closes it, saying why, once
-- the shortfall is back within the threshold. Nobody can open, edit or close an automatic alert by hand,
-- so what an investor sees always follows from verified figures.
-- It measures goods, not money: repayments never touch it, and it never touches exposure.
-- Mirrors deviationPct / isProcurementRisk in src/lib/calculations.ts.
create or replace function private.recalculate_risk()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_dev numeric; v_measured text;
begin
  if tg_op = 'UPDATE'
     and (new.expected_volume, new.actual_volume, new.deviation_threshold_pct, new.verified_report_id)
         is not distinct from
         (old.expected_volume, old.actual_volume, old.deviation_threshold_pct, old.verified_report_id) then
    return null;
  end if;

  if new.expected_volume is null or new.actual_volume is null then
    -- Nothing to measure. "Unknown" must not close an alert, or leave one quoting a removed target.
    if exists (select 1 from public.risk_alerts
               where transaction_id = new.id and auto_generated and status = 'open') then
      raise exception 'the expected volume cannot be removed while a procurement alert is open';
    end if;
    return null;
  end if;

  v_dev := (new.expected_volume - new.actual_volume) / new.expected_volume * 100;
  v_measured := format('Verified procurement is %s %s against %s %s expected',
    trim_scale(new.actual_volume), new.unit, trim_scale(new.expected_volume), new.unit);

  -- Multiplied out rather than divided, so the comparison is exact.
  if (new.expected_volume - new.actual_volume) * 100 > new.deviation_threshold_pct * new.expected_volume then
    insert into public.risk_alerts as a
      (transaction_id, severity, title, detail, is_verified, status, auto_generated,
       report_id, expected_volume, actual_volume, unit, threshold_pct)
    values (
      new.id, 'high', 'Procurement shortfall',
      format('%s, a %s%% shortfall. This alert was raised because the shortfall exceeds the %s%% threshold set for this transaction.',
             v_measured,
             -- Two decimals, or more where two would make the shortfall look equal to the threshold.
             trim_scale(round(v_dev, case when round(v_dev, 2) > new.deviation_threshold_pct then 2 else 6 end)),
             trim_scale(new.deviation_threshold_pct)),
      true, 'open', true,
      new.verified_report_id, new.expected_volume, new.actual_volume, new.unit, new.deviation_threshold_pct)
    on conflict (transaction_id) where auto_generated and status = 'open'::public.alert_status
    do update set severity = excluded.severity, detail = excluded.detail, report_id = excluded.report_id,
        expected_volume = excluded.expected_volume, actual_volume = excluded.actual_volume,
        unit = excluded.unit, threshold_pct = excluded.threshold_pct, updated_at = clock_timestamp()
      where (a.detail, a.report_id) is distinct from (excluded.detail, excluded.report_id);
  else
    -- The reason matters: raising the threshold closes an alert without any goods arriving.
    update public.risk_alerts set
        status = 'mitigated', updated_at = clock_timestamp(), resolved_at = clock_timestamp(),
        report_id = new.verified_report_id, expected_volume = new.expected_volume,
        actual_volume = new.actual_volume, threshold_pct = new.deviation_threshold_pct,
        resolution = concat_ws(' ',
          case when new.actual_volume is distinct from old.actual_volume then
            format('Verified procurement changed from %s to %s %s.', trim_scale(old.actual_volume), trim_scale(new.actual_volume), new.unit) end,
          case when new.expected_volume is distinct from old.expected_volume then
            format('The expected volume was changed from %s to %s %s.', trim_scale(old.expected_volume), trim_scale(new.expected_volume), new.unit) end,
          case when new.deviation_threshold_pct is distinct from old.deviation_threshold_pct then
            format('The alert threshold was changed from %s%% to %s%%.', trim_scale(old.deviation_threshold_pct), trim_scale(new.deviation_threshold_pct)) end,
          format('%s, %s.', v_measured, case
            when v_dev > 0 then format('a %s%% shortfall, which is within the %s%% threshold',
                                       trim_scale(round(v_dev, 2)), trim_scale(new.deviation_threshold_pct))
            when v_dev = 0 then 'which is on target'
            else format('which is %s%% above target', trim_scale(round(-v_dev, 2))) end))
      where transaction_id = new.id and auto_generated and status = 'open';
  end if;
  return null;
end $fn$;

-- Alerts are monitoring history, for every role and every code path: none is ever deleted, and a closed
-- one keeps the figures and the reason it closed with. A new shortfall raises a new alert.
create or replace function private.guard_alert()
returns trigger language plpgsql set search_path = ''
as $fn$
begin
  if tg_op = 'DELETE' then
    raise exception 'a risk alert cannot be deleted';
  end if;
  if old.status <> 'open' then
    raise exception 'a closed risk alert cannot be changed';
  end if;
  return new;
end $fn$;

drop trigger if exists trg_guard_alert on public.risk_alerts;
create trigger trg_guard_alert before update or delete on public.risk_alerts
  for each row execute function private.guard_alert();

drop trigger if exists trg_recalculate_risk on public.transactions;
create trigger trg_recalculate_risk after insert or update on public.transactions
  for each row execute function private.recalculate_risk();

-- ========================= Repayments =========================
-- The boundary itself, for every role and every code path: repayments are in the transaction's currency,
-- never add up to more than was deployed, and are permanent once recorded. A reversal undoes one whole
-- repayment. It checks after the insert, holding the transaction's row, so of two repayments arriving
-- together the second counts the first.
create or replace function private.guard_repayment()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_tx public.transactions;
begin
  if tg_op <> 'INSERT' then
    raise exception 'a recorded repayment cannot be changed or deleted';
  end if;
  select * into v_tx from public.transactions where id = new.transaction_id for no key update;
  if new.currency is distinct from v_tx.currency then
    raise exception 'repayment currency must match the transaction currency (%)', v_tx.currency;
  end if;
  if new.reverses_id is not null and not exists (
    select 1 from public.repayments r
    where r.id = new.reverses_id and r.reverses_id is null and r.amount = -new.amount
  ) then
    raise exception 'a reversal must take back the whole of one repayment';
  end if;
  if public.outstanding_principal(v_tx) < 0 then
    raise exception 'repayment cannot exceed the outstanding principal';
  end if;
  return null;
end $fn$;

drop trigger if exists trg_guard_repayment on public.repayments;
create trigger trg_guard_repayment after insert or update or delete on public.repayments
  for each row execute function private.guard_repayment();

-- The only way to record a repayment. One database transaction: the repayment and its audit entry are
-- both saved or neither is, and exposure follows because it is always worked out from the repayments.
-- Two protections against recording the same money twice:
--   * p_idempotency_key: sending one form again returns the repayment it already recorded.
--   * p_seen_outstanding: the balance on the person's screen. If someone else has recorded a repayment
--     since, nothing is saved (PT409), so they can check that it is not the same one.
drop function if exists public.record_repayment(uuid, numeric, text, uuid);
create or replace function public.record_repayment(
  p_transaction_id uuid, p_amount numeric, p_currency text, p_idempotency_key uuid, p_seen_outstanding numeric)
returns uuid language plpgsql security definer set search_path = ''
as $fn$
declare
  v_tx public.transactions; v_existing public.repayments; v_outstanding numeric; v_id uuid;
begin
  -- First, so other roles cannot probe balances through the error messages below.
  perform private.require_prudent();

  if p_idempotency_key is null then
    raise exception 'idempotency key is required';
  end if;

  select * into v_tx from public.transactions where id = p_transaction_id for no key update;
  if not found then
    raise exception 'transaction not found';
  end if;

  select * into v_existing from public.repayments where idempotency_key = p_idempotency_key;
  if found then
    if (v_existing.transaction_id, v_existing.amount, v_existing.currency)
       is not distinct from (p_transaction_id, p_amount, p_currency) then
      return v_existing.id;
    end if;
    raise exception 'idempotency key was already used for a different repayment'
      using errcode = 'unique_violation';
  end if;

  if p_amount is null or p_amount <= 0 or p_amount = 'NaN' then
    raise exception 'repayment must be an amount greater than zero';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'repayment cannot have more than two decimal places';
  end if;
  if p_currency is distinct from v_tx.currency then
    raise exception 'repayment currency must match the transaction currency (%)', v_tx.currency;
  end if;

  v_outstanding := public.outstanding_principal(v_tx);
  if p_seen_outstanding is distinct from v_outstanding then
    raise exception 'the outstanding principal changed after it was opened; check it again' using errcode = 'PT409';
  end if;
  if p_amount > v_outstanding then
    raise exception 'repayment cannot exceed the outstanding principal';
  end if;

  insert into public.repayments (transaction_id, amount, currency, idempotency_key)
    values (p_transaction_id, p_amount, p_currency, p_idempotency_key)
    returning id into v_id;
  return v_id;
end $fn$;

-- The only way to correct one. The original stays as it was; this adds the entry that takes it back out,
-- and outstanding principal rises through the same sum as always. A repayment can be reversed once.
-- Sending one form again returns the reversal it already recorded.
create or replace function public.reverse_repayment(p_repayment_id uuid, p_reason text, p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path = ''
as $fn$
declare
  v_original public.repayments; v_reversal public.repayments; v_id uuid;
begin
  perform private.require_prudent();

  if p_idempotency_key is null then
    raise exception 'idempotency key is required';
  end if;
  if p_reason is null or p_reason !~ '\S' then
    raise exception 'a reversal needs a reason';
  end if;

  select * into v_original from public.repayments where id = p_repayment_id;
  if not found then
    raise exception 'repayment not found';
  end if;
  if v_original.reverses_id is not null then
    raise exception 'a reversal cannot be reversed; record the repayment again instead';
  end if;
  -- Repayments and reversals on one transaction take turns.
  perform 1 from public.transactions where id = v_original.transaction_id for no key update;

  select * into v_reversal from public.repayments where reverses_id = p_repayment_id;
  if found then
    if (v_reversal.idempotency_key, v_reversal.reason) = (p_idempotency_key, p_reason) then
      return v_reversal.id;
    end if;
    raise exception 'this repayment has already been reversed' using errcode = 'unique_violation';
  end if;

  insert into public.repayments (transaction_id, amount, currency, idempotency_key, reverses_id, reason)
    values (v_original.transaction_id, -v_original.amount, v_original.currency, p_idempotency_key, p_repayment_id, p_reason)
    returning id into v_id;
  return v_id;
end $fn$;

-- ========================= Recommendations =========================
-- Investors can read a recommendation as soon as it is saved, so it may only follow from a published
-- report: one based on a draft would reveal unverified findings. What it says is then fixed; only its
-- status moves, and each move is audited. Withdraw a wrong one and add another.
create or replace function private.guard_recommendation()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  if tg_op = 'DELETE' then
    raise exception 'recommendations cannot be deleted; withdraw it instead';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'recommendations must be created as open';
    end if;
    if not exists (select 1 from public.monitoring_reports where id = new.report_id and status = 'published') then
      raise exception 'a recommendation must follow from a published report';
    end if;
    return new;
  end if;

  if (new.id, new.transaction_id, new.report_id, new.text, new.created_by, new.created_at)
     is distinct from (old.id, old.transaction_id, old.report_id, old.text, old.created_by, old.created_at) then
    raise exception 'a recommendation cannot be reworded or moved; withdraw it and add a new one';
  end if;
  if new.status <> old.status then
    if (old.status, new.status) not in
       (('open','in_progress'), ('in_progress','done'), ('done','in_progress'), ('open','withdrawn'), ('in_progress','withdrawn')) then
      raise exception 'invalid recommendation status change: % to %', old.status, new.status;
    end if;
    new.status_by := (select auth.uid());
    new.status_at := clock_timestamp();
  end if;
  return new;
end $fn$;

drop trigger if exists trg_guard_recommendation on public.recommendations;
create trigger trg_guard_recommendation before insert or update or delete on public.recommendations
  for each row execute function private.guard_recommendation();

-- ========================= Audit log =========================
-- Written by this trigger, and for evidence access by the function below. The actor always comes from the
-- verified JWT, never from input.
-- metadata: the new row on create (or reversal), the old row on delete, {column: {from, to}} on update.
create or replace function private.write_audit()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_old jsonb; v_new jsonb; v_meta jsonb; v_event text;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old) - 'updated_at'; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new) - 'updated_at'; end if;

  if tg_op = 'INSERT' then
    v_event := case when v_new ->> 'reverses_id' is null then 'created' else 'reversed' end; v_meta := v_new;
  elsif tg_op = 'DELETE' then
    v_event := 'deleted'; v_meta := v_old;
  else
    select jsonb_object_agg(n.key, jsonb_build_object('from', v_old -> n.key, 'to', n.value))
      into v_meta
      from jsonb_each(v_new) n where n.value is distinct from v_old -> n.key;
    if v_meta is null then return null; end if;  -- nothing actually changed
    v_event := case when v_meta ? 'status' then v_new ->> 'status' else 'updated' end;
  end if;

  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()),
    coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user),
    tg_table_name || '.' || v_event, tg_table_name,
    (coalesce(v_new, v_old) ->> 'id')::uuid, v_meta);
  return null;
end $fn$;

do $$
declare t text;
begin
  foreach t in array array['organizations','profiles','transactions','milestones','monitoring_reports',
                           'evidence_files','repayments','risk_alerts','recommendations'] loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I
                    for each row execute function private.write_audit()', t);
  end loop;
end $$;

create or replace function private.audit_is_append_only()
returns trigger language plpgsql set search_path = ''
as $fn$ begin raise exception '% is append-only', tg_table_name; end $fn$;

drop trigger if exists trg_audit_immutable on public.audit_log;
create trigger trg_audit_immutable before update or delete on public.audit_log
  for each row execute function private.audit_is_append_only();
drop trigger if exists trg_audit_no_truncate on public.audit_log;
create trigger trg_audit_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_is_append_only();
-- Emptying a table skips the row-by-row guards above, so it is refused separately.
do $$
declare t text;
begin
  foreach t in array array['repayments','risk_alerts','recommendations','evidence_files','commodity_prices'] loop
    execute format('drop trigger if exists trg_no_truncate on public.%I', t);
    execute format('create trigger trg_no_truncate before truncate on public.%I
                    for each statement execute function private.audit_is_append_only()', t);
  end loop;
end $$;

-- Opening evidence changes no row, so no trigger sees it. The download route calls this once it holds the
-- file, and sends the file only if the answer is yes. It decides for itself, from the caller's token and
-- the report as it stands now, instead of recording whatever the app says happened. A file that does not
-- exist is not recorded; the route gives the same answer either way.
create or replace function public.record_evidence_access(p_evidence_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $fn$
declare
  v_name text; v_status public.report_status; v_tx uuid; v_allowed boolean;
begin
  select e.file_name, r.status, r.transaction_id into v_name, v_status, v_tx
    from public.evidence_files e join public.monitoring_reports r on r.id = e.report_id
    where e.id = p_evidence_id;
  if not found or public.auth_role() is null then
    return false;
  end if;
  v_allowed := public.auth_role() = 'prudent' or (v_status = 'published' and public.can_see_tx(v_tx));
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), 'authenticated', 'evidence_files.' || case when v_allowed then 'opened' else 'refused' end,
          'evidence_files', p_evidence_id, jsonb_build_object('file_name', v_name, 'report_status', v_status));
  return v_allowed;
end $fn$;

-- A saved price is never edited or deleted, by anyone. Only a person's decision about showing it can be set.
create or replace function private.guard_price()
returns trigger language plpgsql set search_path = ''
as $fn$
declare v_decision text[] := array['review_decision', 'reviewed_at', 'withdrawn_at', 'is_published'];
begin
  if tg_op = 'UPDATE' then
    if to_jsonb(new) - v_decision = to_jsonb(old) - v_decision then return new; end if;
  end if;
  raise exception 'A saved price is never changed or deleted';
end $fn$;
drop trigger if exists trg_guard_price on public.commodity_prices;
create trigger trg_guard_price before update or delete on public.commodity_prices
  for each row execute function private.guard_price();

-- The only way a price gets in. The server calls it with the service role, after fetching the figures
-- from Eurostat itself: no signed-in user can, not even Prudent, so nobody can submit a price.
-- p_actor is the Prudent user who asked for the update, already checked by the server and again here.
-- Every attempt is recorded, including one that failed and saved nothing.
create or replace function public.record_price_update(
  p_actor uuid, p_source text, p_source_url text, p_published_at timestamptz, p_observations jsonb,
  p_problems jsonb default '[]', p_failure text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
  o record; v_last public.commodity_prices; v_price numeric; v_month text; v_off boolean;
  v_saved jsonb := '[]'; v_unchanged int := 0; v_problems jsonb := coalesce(p_problems, '[]'); v_result jsonb;
begin
  if not exists (select from public.profiles where id = p_actor and role = 'prudent') then
    raise exception 'Only Prudent can update prices' using errcode = '42501';
  end if;
  if p_failure is null then
    lock table public.commodity_prices in share row exclusive mode;  -- one update at a time
    for o in
      select * from jsonb_to_recordset(p_observations) as x(commodity text, series_code text, description text, month date,
        trade_value numeric(18,2), trade_quantity numeric(18,3), change_pct numeric(14,4), implausible boolean, unusual_move boolean)
      order by series_code, month
    loop
      v_month := to_char(o.month, 'YYYY-MM');
      select * into v_last from public.commodity_prices p
        where p.series_code = o.series_code and p.observed_at = o.month::timestamp at time zone 'UTC'
        order by p.published_at desc limit 1;
      if v_last.trade_value = o.trade_value and v_last.trade_quantity = o.trade_quantity then
        v_unchanged := v_unchanged + 1;
      elsif v_last.published_at >= p_published_at then
        -- Different figures, but not from a newer release. Which is right can't be known, so say so.
        v_problems := v_problems || jsonb_build_object('commodity', o.commodity, 'month', v_month,
          'problem', 'differs from the saved figure without a newer release');
      else
        -- If a person took this same figure off display, it stays off when Eurostat publishes it again.
        select p.withdrawn_at is not null or p.review_decision = 'rejected' into v_off from public.commodity_prices p
          where p.series_code = o.series_code and p.observed_at = o.month::timestamp at time zone 'UTC'
            and p.trade_value = o.trade_value and p.trade_quantity = o.trade_quantity
          order by p.published_at desc limit 1;
        insert into public.commodity_prices (commodity, price, currency, unit, source, is_simulated, observed_at,
          series_code, description, source_url, published_at, trade_value, trade_quantity, change_pct, implausible, unusual_move, withdrawn_at)
        values (o.commodity, round(o.trade_value / (nullif(o.trade_quantity, 0) / 10), 4), 'EUR', 'MT', p_source, false,
          o.month::timestamp at time zone 'UTC', o.series_code, o.description, p_source_url, p_published_at,
          o.trade_value, o.trade_quantity, o.change_pct, o.implausible, o.unusual_move, case when v_off then now() end)
        returning price into v_price;
        v_saved := v_saved || jsonb_strip_nulls(jsonb_build_object('commodity', o.commodity, 'series', o.series_code, 'month', v_month,
          'price', v_price, 'previous', v_last.price, 'change_pct', case when o.unusual_move then o.change_pct end,
          'held', nullif(o.implausible, false), 'unusual', nullif(o.unusual_move, false), 'withdrawn', nullif(v_off, false)));
      end if;
    end loop;
  end if;
  v_result := jsonb_strip_nulls(jsonb_build_object('source', p_source, 'published_at', p_published_at, 'failure', p_failure,
    'saved', v_saved, 'unchanged', v_unchanged, 'problems', v_problems));
  -- The signed-in Prudent user did this. The role that ran it for them is kept apart, as executed_as.
  insert into public.audit_log (actor_id, actor_role, action, entity_type, metadata)
  values (p_actor, 'authenticated', 'commodity_prices.' || case when p_failure is null then 'updated' else 'update_failed' end,
          'commodity_prices', v_result || jsonb_build_object('executed_as', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user)));
  return v_result;
end $fn$;

-- A person's decision on a flagged price: whether investors and investees may see it. It can be changed
-- later, from the decision that was on screen. The reason is kept in the audit log, for Prudent only.
create or replace function public.review_price(p_actor uuid, p_price uuid, p_from text, p_decision text, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare v public.commodity_prices;
begin
  if not exists (select from public.profiles where id = p_actor and role = 'prudent') then
    raise exception 'Only Prudent can review prices' using errcode = '42501';
  end if;
  if coalesce(p_decision, '') not in ('accepted', 'rejected') or coalesce(p_reason, '') !~ '\S' or length(p_reason) > 500 then
    raise exception 'A decision and a reason of up to 500 characters are needed';
  end if;
  select * into v from public.commodity_prices where id = p_price for update;
  if not found or not (v.implausible or v.unusual_move) then
    raise exception 'Only a flagged price can be reviewed';
  end if;
  if v.review_decision is distinct from p_from or v.review_decision = p_decision then
    raise exception 'This was reviewed after you opened it' using errcode = 'PT409';
  end if;
  update public.commodity_prices set review_decision = p_decision, reviewed_at = now() where id = p_price;
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, metadata)
  values (p_actor, 'authenticated', 'commodity_prices.' || p_decision, 'commodity_prices', p_price,
          jsonb_strip_nulls(jsonb_build_object('commodity', v.commodity, 'series', v.series_code, 'month', to_char(v.observed_at at time zone 'UTC', 'YYYY-MM'),
            'price', v.price, 'previous_decision', v.review_decision, 'reason', p_reason,
            'executed_as', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user))));
end $fn$;

-- Takes a price off display, or puts it back. A flagged price is accepted or rejected instead. Putting one
-- back undoes only the withdrawal: a figure that is held or rejected stays hidden.
create or replace function public.set_price_withdrawn(p_actor uuid, p_price uuid, p_withdraw boolean, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare v public.commodity_prices;
begin
  if not exists (select from public.profiles where id = p_actor and role = 'prudent') then
    raise exception 'Only Prudent can withdraw prices' using errcode = '42501';
  end if;
  if p_withdraw is null or coalesce(p_reason, '') !~ '\S' or length(p_reason) > 500 then
    raise exception 'A decision and a reason of up to 500 characters are needed';
  end if;
  select * into v from public.commodity_prices where id = p_price for update;
  if not found or v.is_simulated or (p_withdraw and (v.implausible or v.unusual_move)) then
    raise exception 'Only a real price that is not flagged can be withdrawn';
  end if;
  if (v.withdrawn_at is not null) = p_withdraw then
    raise exception 'This was changed after you opened it' using errcode = 'PT409';
  end if;
  update public.commodity_prices set withdrawn_at = case when p_withdraw then now() end where id = p_price;
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, metadata)
  values (p_actor, 'authenticated', 'commodity_prices.' || case when p_withdraw then 'withdrawn' else 'reinstated' end, 'commodity_prices', p_price,
          jsonb_build_object('commodity', v.commodity, 'series', v.series_code, 'month', to_char(v.observed_at at time zone 'UTC', 'YYYY-MM'),
            'price', v.price, 'published_at', v.published_at, 'reason', p_reason,
            'executed_as', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user)));
end $fn$;

-- The audit log with names in place of ids, for people to read. It adds nothing and hides nothing.
-- security_invoker: it runs as the caller, so the log's own policy still decides who sees it (Prudent only).
-- Everything about a record comes from the log itself, so a draft that was deleted can still be named.
create index if not exists idx_audit_newest on public.audit_log(created_at desc, id);
drop view if exists public.audit_trail;
create view public.audit_trail with (security_invoker = true) as
select a.id, a.created_at, a.actor_role, actor.full_name as actor_name, actor_org.name as actor_org_name, a.action, a.entity_type, a.entity_id, a.metadata,
       coalesce(case a.entity_type when 'monitoring_reports' then report_now.summary end,
                record.metadata ->> 'summary', record.metadata ->> 'file_name', record.metadata ->> 'text',
                record.metadata ->> 'title', record.metadata ->> 'name', record.metadata ->> 'full_name') as record_name,
       t.id as transaction_id, investee.name || ', ' || t.commodity as transaction_name, t.unit as transaction_unit,
       report_now.id as report_id  -- the report itself, or the one a file belongs to, if it still exists
from public.audit_log a
left join public.profiles actor on actor.id = a.actor_id
left join public.organizations actor_org on actor_org.id = actor.org_id  -- none for Prudent's own staff
-- Entries for a creation or deletion hold the whole row; the others only what changed.
left join lateral (
  select c.metadata from public.audit_log c
  where c.entity_type = a.entity_type and c.entity_id = a.entity_id and c.metadata ? 'id'
  order by c.created_at limit 1) record on true
left join lateral (
  select c.metadata from public.audit_log c
  where a.entity_type = 'evidence_files' and c.entity_type = 'monitoring_reports'
    and c.entity_id = (record.metadata ->> 'report_id')::uuid and c.metadata ? 'id'
  order by c.created_at limit 1) report on true
left join public.monitoring_reports report_now on report_now.id = case a.entity_type
    when 'monitoring_reports' then a.entity_id
    when 'evidence_files' then (record.metadata ->> 'report_id')::uuid end
left join public.transactions t on t.id = case a.entity_type
    when 'transactions' then a.entity_id
    when 'evidence_files' then (report.metadata ->> 'transaction_id')::uuid
    else (record.metadata ->> 'transaction_id')::uuid end
left join public.organizations investee on investee.id = t.investee_org_id;

-- ========================= Grants =========================
-- Start from nothing, then add back exactly what each role needs. Projects differ in what Supabase
-- grants by default (all or none), so this must not depend on it.
revoke all on table
  public.organizations, public.profiles, public.transactions, public.milestones,
  public.monitoring_reports, public.evidence_files, public.repayments, public.risk_alerts,
  public.recommendations, public.commodity_prices, public.audit_log, public.audit_trail
from anon, authenticated, service_role;

grant usage on schema public to authenticated, service_role;

-- Reads: RLS decides the rows.
grant select on table
  public.organizations, public.profiles, public.transactions, public.milestones,
  public.monitoring_reports, public.evidence_files, public.repayments, public.risk_alerts,
  public.recommendations, public.commodity_prices, public.audit_log
to authenticated, service_role;
grant select on public.audit_trail to authenticated;

-- Writes: RLS restricts these to prudent. Not granted, on purpose:
--   transactions.actual_volume / verified_report_id  -> publish_report()
--   monitoring_reports.status / verified_* / published_* -> verify/reopen/publish_report()
--   repayments (any write)                           -> record_repayment() / reverse_repayment()
--   risk_alerts (any write)                          -> recalculate_risk trigger
--   recommendations.text, or deleting one            -> withdraw it and add another
--   commodity_prices (any write)                     -> record_price_update() / review_price() / set_price_withdrawn(), by the server only
--   audit_log (any write)                            -> write_audit trigger, record_evidence_access() and the price functions
grant insert (id, name, type), update (name) on public.organizations to authenticated;
grant insert (id, investee_org_id, investor_org_id, commodity, capital_deployed, expected_volume,
              unit, deviation_threshold_pct, currency),
      update (expected_volume, deviation_threshold_pct)
  on public.transactions to authenticated;
grant insert (id, transaction_id, title, due_date, status), update (title, due_date, status), delete
  on public.milestones to authenticated;
grant insert (id, transaction_id, summary, findings, reported_volume),
      update (summary, findings, reported_volume), delete
  on public.monitoring_reports to authenticated;
grant insert (id, report_id, storage_path, file_name, file_type), delete
  on public.evidence_files to authenticated;
grant insert (id, transaction_id, report_id, text), update (status) on public.recommendations to authenticated;

-- Service role: seeding users and orgs. It bypasses RLS, so it gets no other table to write to. Prices
-- go through the three functions below, so even this key can't add or change one without an audit entry.
grant insert, update on public.organizations, public.profiles to service_role;
revoke all on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text), public.review_price(uuid, uuid, text, text, text),
  public.set_price_withdrawn(uuid, uuid, boolean, text)
from public, anon, authenticated;
grant execute on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text), public.review_price(uuid, uuid, text, text, text),
  public.set_price_withdrawn(uuid, uuid, boolean, text)
to service_role;

revoke all on function
  public.auth_role(), public.auth_org(), public.can_see_tx(uuid), public.can_see_org(uuid),
  public.verify_report(uuid, timestamptz), public.reopen_report(uuid), public.publish_report(uuid, timestamptz),
  public.record_repayment(uuid, numeric, text, uuid, numeric), public.reverse_repayment(uuid, text, uuid),
  public.outstanding_principal(public.transactions), public.record_evidence_access(uuid)
from public, anon, service_role;
grant execute on function
  public.auth_role(), public.auth_org(), public.can_see_tx(uuid), public.can_see_org(uuid),
  public.verify_report(uuid, timestamptz), public.reopen_report(uuid), public.publish_report(uuid, timestamptz),
  public.record_repayment(uuid, numeric, text, uuid, numeric), public.reverse_repayment(uuid, text, uuid),
  public.outstanding_principal(public.transactions), public.record_evidence_access(uuid)
to authenticated;

-- ========================= Enable RLS =========================
alter table public.organizations     enable row level security;
alter table public.profiles          enable row level security;
alter table public.transactions      enable row level security;
alter table public.milestones        enable row level security;
alter table public.monitoring_reports enable row level security;
alter table public.evidence_files    enable row level security;
alter table public.repayments        enable row level security;
alter table public.risk_alerts       enable row level security;
alter table public.recommendations   enable row level security;
alter table public.commodity_prices  enable row level security;
alter table public.audit_log         enable row level security;

-- ========================= Policies =========================
-- profiles: self-read + prudent read-all. No client writes at all.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.auth_role() = 'prudent');

-- organizations
drop policy if exists orgs_read on public.organizations;
create policy orgs_read on public.organizations for select to authenticated
  using (public.can_see_org(id));
drop policy if exists orgs_write on public.organizations;
create policy orgs_write on public.organizations for all to authenticated
  using (public.auth_role() = 'prudent') with check (public.auth_role() = 'prudent');

-- transactions
drop policy if exists tx_read on public.transactions;
create policy tx_read on public.transactions for select to authenticated using (
  public.auth_role() = 'prudent'
  or (public.auth_role() = 'investor' and investor_org_id = public.auth_org())
  or (public.auth_role() = 'investee' and investee_org_id = public.auth_org())
);
drop policy if exists tx_write on public.transactions;
create policy tx_write on public.transactions for all to authenticated
  using (public.auth_role() = 'prudent') with check (public.auth_role() = 'prudent');

-- milestones
drop policy if exists milestones_read on public.milestones;
create policy milestones_read on public.milestones for select to authenticated
  using (public.can_see_tx(transaction_id));
drop policy if exists milestones_write on public.milestones;
create policy milestones_write on public.milestones for all to authenticated
  using (public.auth_role() = 'prudent') with check (public.auth_role() = 'prudent');

-- monitoring_reports: prudent all; others only PUBLISHED for their transactions
drop policy if exists reports_read on public.monitoring_reports;
create policy reports_read on public.monitoring_reports for select to authenticated using (
  public.auth_role() = 'prudent'
  or (status = 'published'::public.report_status and public.can_see_tx(transaction_id))
);
drop policy if exists reports_write on public.monitoring_reports;
create policy reports_write on public.monitoring_reports for all to authenticated
  using (public.auth_role() = 'prudent') with check (public.auth_role() = 'prudent');

-- evidence: prudent all; others only if the parent report is published and visible.
-- Evidence is part of what gets verified, so it can only change while the report is a draft.
drop policy if exists evidence_read on public.evidence_files;
create policy evidence_read on public.evidence_files for select to authenticated using (
  public.auth_role() = 'prudent'
  or exists (
    select 1 from public.monitoring_reports r
    where r.id = report_id
      and r.status = 'published'::public.report_status
      and public.can_see_tx(r.transaction_id)
  )
);
drop policy if exists evidence_write on public.evidence_files;
create policy evidence_write on public.evidence_files for all to authenticated
  using (public.auth_role() = 'prudent' and exists (
    select 1 from public.monitoring_reports r where r.id = report_id and r.status = 'draft'))
  with check (public.auth_role() = 'prudent' and exists (
    select 1 from public.monitoring_reports r where r.id = report_id and r.status = 'draft'));

-- repayments: read only; writes go through record_repayment() and reverse_repayment()
drop policy if exists repay_read on public.repayments;
create policy repay_read on public.repayments for select to authenticated
  using (public.can_see_tx(transaction_id));

-- risk_alerts: read only; written by the recalculate_risk trigger. Prudent sees all; others only VERIFIED
-- alerts for their transactions.
drop policy if exists alerts_read on public.risk_alerts;
create policy alerts_read on public.risk_alerts for select to authenticated using (
  public.auth_role() = 'prudent'
  or (is_verified = true and public.can_see_tx(transaction_id))
);
drop policy if exists alerts_update on public.risk_alerts;

-- recommendations
drop policy if exists recs_read on public.recommendations;
create policy recs_read on public.recommendations for select to authenticated
  using (public.can_see_tx(transaction_id));
drop policy if exists recs_write on public.recommendations;
create policy recs_write on public.recommendations for all to authenticated
  using (public.auth_role() = 'prudent') with check (public.auth_role() = 'prudent');

-- commodity_prices: investors and investees read real, published figures. Prudent also reads the held,
-- rejected, withdrawn and simulated ones. Nobody signed in can write: there is no policy for it and no grant.
drop policy if exists prices_read on public.commodity_prices;
create policy prices_read on public.commodity_prices for select to authenticated
  using (public.auth_role() = 'prudent' or (is_published and public.auth_role() is not null));
drop policy if exists prices_write on public.commodity_prices;

-- audit_log: prudent read; nobody writes directly
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated
  using (public.auth_role() = 'prudent');
