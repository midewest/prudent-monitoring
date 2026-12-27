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
-- An investee's profile. Investors have none, so an investee who can see who their investor is learns
-- the name and nothing more.
alter table public.organizations
  add column if not exists sector              text,
  add column if not exists location            text,
  add column if not exists registration_number text,
  add column if not exists contact_name        text,
  add column if not exists contact_email       text;
do $$ begin
  alter table public.organizations add constraint only_investees_have_a_profile check (
    type = 'investee' or num_nonnulls(sector, location, registration_number, contact_name, contact_email) = 0);
exception when duplicate_object then null; end $$;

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
-- What the business will do with the capital, and between which dates.
alter table public.transactions
  add column if not exists commercial_activity text,
  add column if not exists starts_on date,
  add column if not exists ends_on   date;
do $$ begin
  alter table public.transactions add constraint tx_ends_after_it_starts check (ends_on >= starts_on);
exception when duplicate_object then null; end $$;
-- The prices the deal was planned on, in naira per unit of goods, and the day they were agreed. Set together or not
-- at all. Estimated profit and the comparison with the market are worked out from these each time, never stored.
alter table public.transactions
  add column if not exists purchase_price  numeric(18,2),
  add column if not exists selling_price   numeric(18,2),
  add column if not exists other_costs     numeric(18,2),
  add column if not exists priced_on       date,
  add column if not exists price_alert_pct numeric(5,2) not null default 10 check (price_alert_pct between 0 and 100);
do $$ begin
  -- NaN counts as larger than Infinity, so "less than Infinity" refuses both.
  alter table public.transactions add constraint tx_prices_are_complete check (
    num_nonnulls(purchase_price, selling_price, other_costs, priced_on) in (0, 4)
    and purchase_price > 0 and purchase_price < 'Infinity' and selling_price > 0 and selling_price < 'Infinity'
    and other_costs >= 0 and other_costs < 'Infinity');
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
-- A published report is never edited. A correction is a new report that names the one it amends and says why, so both
-- stay readable and the history between them is explicit. Each report is amended at most once: the next correction
-- amends the amendment.
alter table public.monitoring_reports
  add column if not exists amends_id uuid,
  add column if not exists amendment_reason text;
do $$ begin
  alter table public.monitoring_reports add constraint amendment_says_why check (
    (amends_id is null) = (amendment_reason is null) and amendment_reason ~ '\S' and amends_id <> id);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.monitoring_reports add constraint amendment_on_same_tx
    foreign key (amends_id, transaction_id) references public.monitoring_reports(id, transaction_id);
exception when duplicate_object then null; end $$;
create unique index if not exists uq_amended_once on public.monitoring_reports(amends_id);

-- What was agreed, and by when. A milestone with a target is a volume or a repayment, and whether it has
-- been met is worked out from verified procurement or recorded repayments, never typed in. Any other is
-- completed by naming the published report that confirms it.
alter table public.milestones
  alter column due_date set not null,
  add column if not exists target_volume numeric(18,3) check (target_volume > 0 and target_volume < 'Infinity'),
  add column if not exists target_repaid numeric(18,2) check (target_repaid > 0 and target_repaid < 'Infinity'),  -- in total, not on its own
  add column if not exists completed_on date,
  add column if not exists report_id uuid,
  add column if not exists created_by uuid default auth.uid() references public.profiles(id),
  add column if not exists status_by uuid references public.profiles(id),  -- null until it first changes
  add column if not exists status_at timestamptz not null default now();
do $$ begin
  alter table public.milestones add constraint milestone_status check (status in ('pending', 'completed', 'withdrawn'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.milestones add constraint milestone_has_title check (title ~ '\S');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.milestones add constraint milestone_has_one_target check (num_nonnulls(target_volume, target_repaid) <= 1);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.milestones add constraint milestone_completion_is_confirmed check (
    num_nonnulls(completed_on, report_id) = case status when 'completed' then 2 else 0 end
    and (status <> 'completed' or num_nonnulls(target_volume, target_repaid) = 0));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.milestones add constraint milestone_report_on_same_tx
    foreign key (report_id, transaction_id) references public.monitoring_reports(id, transaction_id);
exception when duplicate_object then null; end $$;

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
-- Two kinds of automatic alert: verified procurement fell short, or the market price fell since the deal was priced.
alter table public.risk_alerts add column if not exists kind text not null default 'shortfall';
-- At most one open automatic alert of each kind per transaction. This is what makes generation idempotent.
drop index if exists public.uq_open_auto_alert;
create unique index if not exists uq_open_alert_of_each_kind on public.risk_alerts(transaction_id, kind)
  where auto_generated and status = 'open'::public.alert_status;
-- The figures behind an automatic alert. An open alert is kept in step with its transaction and the market; a closed
-- one keeps the figures it closed on, and says why it closed.
alter table public.risk_alerts
  add column if not exists report_id uuid,                    -- the published report behind actual_volume
  add column if not exists expected_volume numeric(18,3) check (expected_volume > 0),
  add column if not exists actual_volume numeric(18,3) check (actual_volume >= 0),
  add column if not exists unit text,
  add column if not exists threshold_pct numeric(5,2),
  add column if not exists deviation_pct numeric
    generated always as (round((expected_volume - actual_volume) / expected_volume * 100, 6)) stored,
  add column if not exists resolved_at timestamptz,
  add column if not exists resolution text,
  -- For a price fall: the reference price in naira per tonne, in the month the deal was priced and in the latest one.
  add column if not exists price_series text,
  add column if not exists base_month   date,
  add column if not exists base_price   numeric(18,2) check (base_price > 0),
  add column if not exists latest_month date,
  add column if not exists latest_price numeric(18,2) check (latest_price > 0),
  add column if not exists fall_pct numeric
    generated always as (round((base_price - latest_price) / base_price * 100, 6)) stored;
do $$ begin
  alter table public.risk_alerts add constraint alert_report_on_same_tx
    foreign key (report_id, transaction_id) references public.monitoring_reports(id, transaction_id);
exception when duplicate_object then null; end $$;
-- Alerts raised before these columns existed. An open one always describes its transaction as it is.
update public.risk_alerts a
  set report_id = t.verified_report_id, expected_volume = t.expected_volume, actual_volume = t.actual_volume,
      unit = t.unit, threshold_pct = t.deviation_threshold_pct
  from public.transactions t
  where t.id = a.transaction_id and a.auto_generated and a.kind = 'shortfall' and a.status = 'open' and a.report_id is null;
alter table public.risk_alerts drop constraint if exists alert_shows_its_figures;
alter table public.risk_alerts add constraint alert_shows_its_figures check (
  case kind
    when 'shortfall' then num_nonnulls(price_series, base_month, base_price, latest_month, latest_price) = 0
      and (not auto_generated
        or (num_nulls(report_id, expected_volume, actual_volume, unit, threshold_pct) = 0
            and (status <> 'open' or (expected_volume - actual_volume) * 100 > threshold_pct * expected_volume)))
    when 'price_fall' then auto_generated and num_nonnulls(report_id, expected_volume, actual_volume, unit) = 0
      and num_nulls(price_series, base_month, base_price, latest_month, latest_price, threshold_pct) = 0
      and (status <> 'open' or (base_price - latest_price) * 100 > threshold_pct * base_price)
    else false end);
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
  add column if not exists series_code    text,           -- the exact series, in its source's own terms
  add column if not exists description    text,           -- what it measures, in the words used when it was saved
  add column if not exists source_url     text,           -- the request that returned it
  add column if not exists published_at   timestamptz,    -- the release it came from
  add column if not exists trade_value    numeric(18,2),  -- as published by Eurostat, in euros
  add column if not exists trade_quantity numeric(18,3),  -- as published by Eurostat, in units of 100 kg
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
alter table public.commodity_prices drop constraint if exists price_has_its_source, drop constraint if exists price_is_the_published_figure;
-- A made-up price can never carry a source, and a real one can never lack it.
alter table public.commodity_prices add constraint price_has_its_source check (
  case when is_simulated
    then num_nonnulls(series_code, description, source_url, published_at, trade_value, trade_quantity, change_pct, review_decision, withdrawn_at) = 0
         and not implausible and not unusual_move
    else num_nulls(series_code, description, source_url, published_at) = 0 and num_nonnulls(trade_value, trade_quantity) in (0, 2) end);
-- Eurostat publishes a value and a weight, and the price must be exactly what they give. The IMF publishes the price itself.
-- NaN counts as larger than Infinity, so "less than Infinity" refuses both.
alter table public.commodity_prices add constraint price_is_the_published_figure check (is_simulated or (
  price > 0 and price < 'Infinity' and unit = 'MT'
  and case when trade_value is null then currency = 'USD' and series_code like 'IMF.RES,PCPS:%'
    else currency = 'EUR' and trade_value > 0 and trade_value < 'Infinity' and trade_quantity > 0 and trade_quantity < 'Infinity'
         and price = round(trade_value / (trade_quantity / 10), 4) end  -- 10 units of 100 kg to the tonne
  and observed_at at time zone 'UTC' = date_trunc('month', observed_at at time zone 'UTC')
  and published_at at time zone 'UTC' >= (observed_at at time zone 'UTC') + interval '1 month'));
do $$ begin
  alter table public.commodity_prices add constraint price_review_is_complete check (
    num_nonnulls(review_decision, reviewed_at) in (0, 2) and (review_decision is null or implausible or unusual_move));
exception when duplicate_object then null; end $$;
-- One row for each month in each release. A revision is a new row beside the old one.
create unique index if not exists idx_prices_release on public.commodity_prices(series_code, observed_at, published_at)
  where not is_simulated;

-- What one euro was worth, from the European Commission's official rate for each month. Used only to put reference
-- prices into naira. A saved rate is never changed or deleted.
create table if not exists public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  currency text not null check (currency in ('NGN', 'USD')),
  month date not null check (extract(day from month) = 1),
  per_euro numeric(18,6) not null check (per_euro > 0 and per_euro < 'Infinity'),
  source text not null,
  source_url text not null,
  fetched_at timestamptz not null default now(),
  unique (currency, month)
);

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

-- Is this organisation visible to the current user? Your own, plus the other party on your own
-- transactions: an investee can always see which investors have access to its records.
create or replace function public.can_see_org(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $fn$
  select coalesce(
    public.auth_role() = 'prudent'
    or p_org = public.auth_org()
    or (public.auth_role() = 'investor' and exists (
      select 1 from public.transactions t
      where t.investee_org_id = p_org and t.investor_org_id = public.auth_org()
    ))
    or (public.auth_role() = 'investee' and exists (
      select 1 from public.transactions t
      where t.investor_org_id = p_org and t.investee_org_id = public.auth_org()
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
    if new.amends_id is not null and not exists (
      select 1 from public.monitoring_reports r where r.id = new.amends_id and r.status = 'published') then
      raise exception 'only a published report can be amended';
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
  if new.amends_id is distinct from old.amends_id then
    raise exception 'which report this one amends cannot be changed';
  end if;
  if old.status = 'verified'
     and (new.summary, new.findings, new.reported_volume, new.amendment_reason)
         is distinct from (old.summary, old.findings, old.reported_volume, old.amendment_reason) then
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
-- When a measurement was first published, however often it has been corrected since. Null for no report.
create or replace function private.first_published(p_report_id uuid)
returns timestamptz language sql stable set search_path = ''
as $fn$
  with recursive versions as (
    select amends_id, published_at from public.monitoring_reports where id = p_report_id
    union all
    select r.amends_id, r.published_at from public.monitoring_reports r join versions v on r.id = v.amends_id)
  select published_at from versions where amends_id is null
$fn$;

create or replace function public.publish_report(p_report_id uuid, p_seen_updated_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  v_report public.monitoring_reports; v_amended public.monitoring_reports;
begin
  perform private.require_prudent();
  -- Publications on one transaction happen one at a time, so the volume shown is always the one from
  -- the report published last.
  perform 1 from public.transactions
    where id = (select transaction_id from public.monitoring_reports where id = p_report_id)
    for no key update;
  v_report := private.lock_report(p_report_id, 'verified', p_seen_updated_at, 'report not found or not verified');
  select * into v_amended from public.monitoring_reports where id = v_report.amends_id;
  if v_amended.reported_volume is not null and v_report.reported_volume is null then
    raise exception 'an amendment must state the volume, because the report it amends did' using errcode = 'PT412';
  end if;

  update public.monitoring_reports
    set status = 'published', published_by = (select auth.uid()), published_at = clock_timestamp()
    where id = p_report_id;
  if v_report.reported_volume is not null then
    update public.transactions
      set actual_volume = v_report.reported_volume, verified_report_id = p_report_id
      where id = v_report.transaction_id
        -- Correcting an old report must not undo a newer measurement. Mirrors setsVolume in src/lib/reports/amendments.ts.
        and (private.first_published(verified_report_id) > private.first_published(v_report.amends_id)) is not true;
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
               where transaction_id = new.id and kind = 'shortfall' and auto_generated and status = 'open') then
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
    on conflict (transaction_id, kind) where auto_generated and status = 'open'::public.alert_status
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
      where transaction_id = new.id and kind = 'shortfall' and auto_generated and status = 'open';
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

-- The one reference each commodity is compared with. Lithium has none: the reference is for a refined chemical, not
-- ore. Mirrors `benchmark` in src/lib/prices/references.ts, and a test checks that the two agree.
create or replace function private.benchmark_series(p_commodity text)
returns text language sql immutable set search_path = ''
as $fn$
  select case lower(btrim(p_commodity))
    when 'sesame' then 'DS-045409:M.EU27_2020.NG.120740.1'
    when 'soybeans' then 'IMF.RES,PCPS:G001.PSOYB.USD.M' end
$fn$;

-- A reference in naira per tonne, newest month first: only figures on display, each at the official rate for its own
-- month, and only months that have both. Mirrors inNaira in src/lib/prices/naira.ts.
create or replace function private.reference_in_naira(p_series text)
returns table (month date, price numeric) language sql stable set search_path = ''
as $fn$
  select distinct on (n.month) n.month, round(p.price * n.per_euro / case p.currency when 'EUR' then 1 else own.per_euro end, 2)
  from public.commodity_prices p
  join public.exchange_rates n on n.currency = 'NGN' and n.month = (p.observed_at at time zone 'UTC')::date
  left join public.exchange_rates own on own.currency = p.currency and own.month = n.month
  where p.series_code = p_series and p.is_published and (p.currency = 'EUR' or own.per_euro is not null)
  order by n.month desc, p.published_at desc
$fn$;

-- Opens, refreshes or closes the one price alert on a transaction: raised when the reference price has fallen by more
-- than the threshold since the month the deal was priced. Like a shortfall, nobody can open or close one by hand.
create or replace function private.recalculate_price_alert(t public.transactions)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  v_series text := private.benchmark_series(t.commodity);
  v_open public.risk_alerts; v_base record; v_latest record; v_fall numeric; v_moved text; v_why text;
begin
  select * into v_open from public.risk_alerts
    where transaction_id = t.id and kind = 'price_fall' and auto_generated and status = 'open';
  if t.priced_on is null then
    if v_open.id is not null then
      raise exception 'the agreed prices cannot be removed while a price alert is open';
    end if;
    return;
  end if;

  select * into v_latest from private.reference_in_naira(v_series) r limit 1;
  select * into v_base from private.reference_in_naira(v_series) r where r.month = date_trunc('month', t.priced_on::timestamp)::date;
  if v_base.month is null or v_latest.month < v_base.month then
    -- Nothing to compare: the month isn't published yet, or a figure was taken off display.
    v_why := 'There is no longer a reference price to compare with, so this can''t be measured.';
  else
    v_fall := (v_base.price - v_latest.price) / v_base.price * 100;
    v_moved := format('from %s naira per tonne in %s, when this deal was priced, to %s in %s',
      to_char(v_base.price, 'FM999,999,999,999,990'), to_char(v_base.month, 'FMMonth YYYY'),
      to_char(v_latest.price, 'FM999,999,999,999,990'), to_char(v_latest.month, 'FMMonth YYYY'));
    if (v_base.price - v_latest.price) * 100 > t.price_alert_pct * v_base.price then
      insert into public.risk_alerts as a
        (transaction_id, kind, severity, title, detail, is_verified, status, auto_generated, threshold_pct,
         price_series, base_month, base_price, latest_month, latest_price)
      values (t.id, 'price_fall', 'medium', 'Market price fall',
        format('The reference price of %s went %s: a fall of %s%%. This alert was raised because that exceeds the %s%% threshold set for this transaction.',
               lower(t.commodity), v_moved,
               trim_scale(round(v_fall, case when round(v_fall, 2) > t.price_alert_pct then 2 else 6 end)), trim_scale(t.price_alert_pct)),
        true, 'open', true, t.price_alert_pct, v_series, v_base.month, v_base.price, v_latest.month, v_latest.price)
      on conflict (transaction_id, kind) where auto_generated and status = 'open'::public.alert_status
      do update set detail = excluded.detail, threshold_pct = excluded.threshold_pct, price_series = excluded.price_series,
          base_month = excluded.base_month, base_price = excluded.base_price, latest_month = excluded.latest_month,
          latest_price = excluded.latest_price, updated_at = clock_timestamp()
        where a.detail is distinct from excluded.detail;
      return;
    end if;
    v_why := concat_ws(' ',
      case when v_open.threshold_pct <> t.price_alert_pct then
        format('The alert threshold was changed from %s%% to %s%%.', trim_scale(v_open.threshold_pct), trim_scale(t.price_alert_pct)) end,
      case when v_latest.month = v_base.month then
        format('The latest reference price of %s is the one for %s, when this deal was priced, so there is no fall to measure.', lower(t.commodity), to_char(v_base.month, 'FMMonth YYYY'))
      else format('The reference price of %s went %s, %s.', lower(t.commodity), v_moved,
        case when v_fall > 0 then format('a fall of %s%%, which is within the %s%% threshold', trim_scale(round(v_fall, 2)), trim_scale(t.price_alert_pct))
             else 'so it has not fallen' end) end);
  end if;
  update public.risk_alerts set status = 'mitigated', updated_at = clock_timestamp(), resolved_at = clock_timestamp(), resolution = v_why,
      base_month = coalesce(v_base.month, base_month), base_price = coalesce(v_base.price, base_price), threshold_pct = t.price_alert_pct,
      latest_month = coalesce(v_latest.month, latest_month), latest_price = coalesce(v_latest.price, latest_price)
    where id = v_open.id;
end $fn$;

-- After any change to what prices are on display. Each transaction is locked first, so a change of its terms at the
-- same moment is either seen here or sees the new prices itself. That includes those with no agreed prices yet: they
-- might be being recorded now.
create or replace function private.recalculate_price_alerts()
returns void language plpgsql security definer set search_path = ''
as $fn$
declare t public.transactions;
begin
  for t in select * from public.transactions order by id for no key update loop
    perform private.recalculate_price_alert(t);
  end loop;
end $fn$;

create or replace function private.price_terms_changed()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
begin
  if tg_op = 'INSERT' or (new.commodity, new.priced_on, new.price_alert_pct) is distinct from (old.commodity, old.priced_on, old.price_alert_pct) then
    perform private.recalculate_price_alert(new);
  end if;
  return null;
end $fn$;
drop trigger if exists trg_price_terms_changed on public.transactions;
create trigger trg_price_terms_changed after insert or update on public.transactions
  for each row execute function private.price_terms_changed();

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

-- ========================= Milestones =========================
-- Investors and investees rely on what was agreed, so it is then fixed, and a date can't slip quietly.
-- Withdraw a wrong one and add another. Completing one takes a published report, for every role: nobody
-- is told that something happened before it has been verified.
create or replace function private.guard_milestone()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  v_capital numeric;
begin
  if tg_op = 'DELETE' then
    raise exception 'milestones cannot be deleted; withdraw it instead';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'milestones must be created as pending';
    end if;
    -- Waits for any change to the capital in progress, so the two are always checked against each other.
    select capital_deployed into v_capital from public.transactions where id = new.transaction_id for share;
    if new.target_repaid > v_capital then
      raise exception 'a repayment milestone cannot be more than the capital deployed';
    end if;
    return new;
  end if;

  if (new.id, new.transaction_id, new.title, new.due_date, new.target_volume, new.target_repaid, new.created_by, new.created_at)
     is distinct from (old.id, old.transaction_id, old.title, old.due_date, old.target_volume, old.target_repaid, old.created_by, old.created_at) then
    raise exception 'an agreed milestone cannot be changed; withdraw it and add a new one';
  end if;
  if new.status = old.status then
    if (new.completed_on, new.report_id) is distinct from (old.completed_on, old.report_id) then
      raise exception 'a completed milestone cannot be changed; reopen it first';
    end if;
    return new;
  end if;
  if (old.status, new.status) not in (('pending','completed'), ('completed','pending'), ('pending','withdrawn')) then
    raise exception 'invalid milestone status change: % to %', old.status, new.status;
  end if;
  if new.status = 'completed' then
    if not exists (select 1 from public.monitoring_reports
                   where id = new.report_id and transaction_id = new.transaction_id and status = 'published') then
      raise exception 'a milestone is completed by a published report on the same transaction';
    end if;
    if new.completed_on > (now() at time zone 'Africa/Lagos')::date then
      raise exception 'a milestone cannot be completed in the future';
    end if;
  end if;
  new.status_by := (select auth.uid());
  new.status_at := clock_timestamp();
  return new;
end $fn$;

drop trigger if exists trg_guard_milestone on public.milestones;
create trigger trg_guard_milestone before insert or update or delete on public.milestones
  for each row execute function private.guard_milestone();

-- ========================= Transaction details =========================
-- The only way to change what a transaction is. The activity and dates can always be updated. The parties,
-- goods, unit and capital can be put right only until something rests on them: once a report is published
-- or a repayment recorded, changing them would rewrite what investors were already shown, or move
-- it to someone else. No investee or investor can reach this, so neither can end the other's access.
-- p_seen is the details as they were on screen. If any has changed since, nothing is saved (PT409).
create or replace function public.update_transaction_details(
  p_transaction_id uuid, p_investee uuid, p_investor uuid, p_commodity text, p_capital numeric, p_unit text,
  p_activity text, p_starts_on date, p_ends_on date, p_seen jsonb)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  v_tx public.transactions;
begin
  perform private.require_prudent();
  -- Publications and repayments take the same lock, so neither can slip in between the check and the change.
  select * into v_tx from public.transactions where id = p_transaction_id for no key update;
  if not found then
    raise exception 'transaction not found';
  end if;
  if p_seen is distinct from jsonb_build_object(
       'investee', v_tx.investee_org_id, 'investor', v_tx.investor_org_id, 'commodity', v_tx.commodity,
       'capital', v_tx.capital_deployed, 'unit', v_tx.unit, 'activity', v_tx.commercial_activity,
       'starts', v_tx.starts_on, 'ends', v_tx.ends_on) then
    raise exception 'the transaction changed after it was opened; check it again' using errcode = 'PT409';
  end if;

  if (p_investee, p_investor, p_commodity, p_capital, p_unit) is distinct from
     (v_tx.investee_org_id, v_tx.investor_org_id, v_tx.commodity, v_tx.capital_deployed, v_tx.unit) then
    if exists (select 1 from public.repayments where transaction_id = p_transaction_id)
       or exists (select 1 from public.monitoring_reports where transaction_id = p_transaction_id and status = 'published') then
      raise exception 'the parties, goods, unit and capital are fixed once a report is published or a repayment recorded'
        using errcode = 'PT422';
    end if;
    if p_capital is null or p_capital <= 0 or p_capital <> round(p_capital, 2) then
      raise exception 'capital must be an amount greater than zero, with at most two decimal places';
    end if;
    if exists (select 1 from public.milestones
               where transaction_id = p_transaction_id and status <> 'withdrawn' and target_repaid > p_capital) then
      raise exception 'a repayment milestone is more than this capital; withdraw it first' using errcode = 'PT412';
    end if;
  end if;

  update public.transactions set
      investee_org_id = p_investee, investor_org_id = p_investor, commodity = p_commodity, capital_deployed = p_capital,
      unit = p_unit, commercial_activity = p_activity, starts_on = p_starts_on, ends_on = p_ends_on
    where id = p_transaction_id;
end $fn$;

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
  foreach t in array array['repayments','risk_alerts','recommendations','milestones','evidence_files','commodity_prices','exchange_rates'] loop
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
-- from their source itself: no signed-in user can, not even Prudent, so nobody can submit a price.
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
        trade_value numeric(18,2), trade_quantity numeric(18,3), quoted_price numeric(18,4), change_pct numeric(14,4), implausible boolean, unusual_move boolean)
      order by series_code, month
    loop
      v_month := to_char(o.month, 'YYYY-MM');
      -- Published as it is, or worked out here from the published value and weight.
      v_price := coalesce(o.quoted_price, round(o.trade_value / (nullif(o.trade_quantity, 0) / 10), 4));
      select * into v_last from public.commodity_prices p
        where p.series_code = o.series_code and p.observed_at = o.month::timestamp at time zone 'UTC'
        order by p.published_at desc limit 1;
      if v_last.price = v_price and (v_last.trade_value, v_last.trade_quantity) is not distinct from (o.trade_value, o.trade_quantity) then
        v_unchanged := v_unchanged + 1;
      elsif v_last.published_at >= p_published_at then
        -- Different figures, but not from a newer release. Which is right can't be known, so say so.
        v_problems := v_problems || jsonb_build_object('commodity', o.commodity, 'month', v_month,
          'problem', 'differs from the saved figure without a newer release');
      else
        -- If a person took this same figure off display, it stays off when it is published again.
        select p.withdrawn_at is not null or p.review_decision = 'rejected' into v_off from public.commodity_prices p
          where p.series_code = o.series_code and p.observed_at = o.month::timestamp at time zone 'UTC'
            and p.price = v_price and (p.trade_value, p.trade_quantity) is not distinct from (o.trade_value, o.trade_quantity)
          order by p.published_at desc limit 1;
        insert into public.commodity_prices (commodity, price, currency, unit, source, is_simulated, observed_at,
          series_code, description, source_url, published_at, trade_value, trade_quantity, change_pct, implausible, unusual_move, withdrawn_at)
        values (o.commodity, v_price, case when o.quoted_price is null then 'EUR' else 'USD' end, 'MT', p_source, false,
          o.month::timestamp at time zone 'UTC', o.series_code, o.description, p_source_url, p_published_at,
          o.trade_value, o.trade_quantity, o.change_pct, o.implausible, o.unusual_move, case when v_off then now() end);
        v_saved := v_saved || jsonb_strip_nulls(jsonb_build_object('commodity', o.commodity, 'series', o.series_code, 'month', v_month,
          'price', v_price, 'currency', case when o.quoted_price is null then 'EUR' else 'USD' end, 'previous', v_last.price, 'change_pct', case when o.unusual_move then o.change_pct end,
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
  if v_saved <> '[]' then perform private.recalculate_price_alerts(); end if;
  return v_result;
end $fn$;

create or replace function private.guard_rate()
returns trigger language plpgsql set search_path = ''
as $fn$ begin raise exception 'A saved exchange rate is never changed or deleted'; end $fn$;
drop trigger if exists trg_guard_rate on public.exchange_rates;
create trigger trg_guard_rate before update or delete on public.exchange_rates
  for each row execute function private.guard_rate();

-- The only way an exchange rate gets in, on the same terms as a price.
create or replace function public.record_exchange_rates(
  p_actor uuid, p_source text, p_source_url text, p_rates jsonb, p_problems jsonb default '[]', p_failure text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
  o record; v_last numeric; v_saved int := 0; v_unchanged int := 0; v_problems jsonb := coalesce(p_problems, '[]'); v_result jsonb;
begin
  if not exists (select from public.profiles where id = p_actor and role = 'prudent') then
    raise exception 'Only Prudent can update exchange rates' using errcode = '42501';
  end if;
  if p_failure is null then
    lock table public.exchange_rates in share row exclusive mode;  -- one update at a time
    for o in select * from jsonb_to_recordset(p_rates) as x(currency text, month date, per_euro numeric(18,6)) order by currency, month loop
      select per_euro into v_last from public.exchange_rates where currency = o.currency and month = o.month;
      if v_last = o.per_euro then
        v_unchanged := v_unchanged + 1;
      elsif v_last is not null then
        v_problems := v_problems || jsonb_build_object('commodity', o.currency, 'month', to_char(o.month, 'YYYY-MM'),
          'problem', format('is now published as %s. The saved rate, %s, was kept', trim_scale(o.per_euro), trim_scale(v_last)));
      else
        insert into public.exchange_rates (currency, month, per_euro, source, source_url) values (o.currency, o.month, o.per_euro, p_source, p_source_url);
        v_saved := v_saved + 1;
      end if;
    end loop;
  end if;
  v_result := jsonb_strip_nulls(jsonb_build_object('source', p_source, 'failure', p_failure, 'rates_saved', v_saved, 'unchanged', v_unchanged, 'problems', v_problems));
  insert into public.audit_log (actor_id, actor_role, action, entity_type, metadata)
  values (p_actor, 'authenticated', 'commodity_prices.' || case when p_failure is null then 'rates_updated' else 'rates_update_failed' end, 'commodity_prices',
          v_result || jsonb_build_object('executed_as', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user)));
  if v_saved > 0 then perform private.recalculate_price_alerts(); end if;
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
            'price', v.price, 'currency', v.currency, 'previous_decision', v.review_decision, 'reason', p_reason,
            'executed_as', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user))));
  perform private.recalculate_price_alerts();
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
            'price', v.price, 'currency', v.currency, 'published_at', v.published_at, 'reason', p_reason,
            'executed_as', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user)));
  perform private.recalculate_price_alerts();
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
       -- When a transaction was given to someone else: the names behind the ids in the entry.
       case when a.metadata ?| array['investee_org_id', 'investor_org_id'] and not a.metadata ? 'id' then
         (select jsonb_object_agg(o.id, o.name) from public.organizations o
          where o.id::text in (a.metadata #>> '{investee_org_id,from}', a.metadata #>> '{investee_org_id,to}',
                               a.metadata #>> '{investor_org_id,from}', a.metadata #>> '{investor_org_id,to}')) end as party_names,
       report_now.id as report_id,  -- the report itself, or the one a file belongs to, if it still exists
       case a.entity_type when 'monitoring_reports' then (record.metadata ->> 'amends_id')::uuid end as amends_id  -- the report it corrects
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
  public.recommendations, public.commodity_prices, public.exchange_rates, public.audit_log, public.audit_trail
from anon, authenticated, service_role;

grant usage on schema public to authenticated, service_role;

-- Reads: RLS decides the rows.
grant select on table
  public.organizations, public.profiles, public.transactions, public.milestones,
  public.monitoring_reports, public.evidence_files, public.repayments, public.risk_alerts,
  public.recommendations, public.commodity_prices, public.exchange_rates, public.audit_log
to authenticated, service_role;
grant select on public.audit_trail to authenticated;

-- Writes: RLS restricts these to prudent. Not granted, on purpose:
--   transactions.actual_volume / verified_report_id  -> publish_report()
--   monitoring_reports.status / verified_* / published_* -> verify/reopen/publish_report()
--   repayments (any write)                           -> record_repayment() / reverse_repayment()
--   risk_alerts (any write)                          -> recalculate_risk and recalculate_price_alert
--   monitoring_reports.amends_id, once set           -> a new report
--   recommendations.text, or deleting one            -> withdraw it and add another
--   milestones: what was agreed, or deleting one     -> withdraw it and add another
--   transactions: parties, goods, unit, capital, activity, dates -> update_transaction_details()
--   commodity_prices (any write)                     -> record_price_update() / review_price() / set_price_withdrawn(), by the server only
--   exchange_rates (any write)                       -> record_exchange_rates(), by the server only
--   audit_log (any write)                            -> write_audit trigger, record_evidence_access() and the price functions
grant insert (id, name, type, sector, location, registration_number, contact_name, contact_email),
      update (name, sector, location, registration_number, contact_name, contact_email)
  on public.organizations to authenticated;
grant insert (id, investee_org_id, investor_org_id, commodity, capital_deployed, expected_volume,
              unit, deviation_threshold_pct, currency, commercial_activity, starts_on, ends_on),
      update (expected_volume, deviation_threshold_pct, purchase_price, selling_price, other_costs, priced_on, price_alert_pct)
  on public.transactions to authenticated;
grant insert (id, transaction_id, title, due_date, target_volume, target_repaid),
      update (status, completed_on, report_id)
  on public.milestones to authenticated;
grant insert (id, transaction_id, summary, findings, reported_volume, amends_id, amendment_reason),
      update (summary, findings, reported_volume, amendment_reason), delete
  on public.monitoring_reports to authenticated;
grant insert (id, report_id, storage_path, file_name, file_type), delete
  on public.evidence_files to authenticated;
grant insert (id, transaction_id, report_id, text), update (status) on public.recommendations to authenticated;

-- Service role: seeding users and orgs. It bypasses RLS, so it gets no other table to write to. Prices
-- and rates go through the functions below, so even this key can't add or change one without an audit entry.
grant insert, update on public.organizations, public.profiles to service_role;
revoke all on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text), public.review_price(uuid, uuid, text, text, text),
  public.set_price_withdrawn(uuid, uuid, boolean, text), public.record_exchange_rates(uuid, text, text, jsonb, jsonb, text)
from public, anon, authenticated;
grant execute on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text), public.review_price(uuid, uuid, text, text, text),
  public.set_price_withdrawn(uuid, uuid, boolean, text), public.record_exchange_rates(uuid, text, text, jsonb, jsonb, text)
to service_role;

revoke all on function
  public.auth_role(), public.auth_org(), public.can_see_tx(uuid), public.can_see_org(uuid),
  public.verify_report(uuid, timestamptz), public.reopen_report(uuid), public.publish_report(uuid, timestamptz),
  public.record_repayment(uuid, numeric, text, uuid, numeric), public.reverse_repayment(uuid, text, uuid),
  public.outstanding_principal(public.transactions), public.record_evidence_access(uuid),
  public.update_transaction_details(uuid, uuid, uuid, text, numeric, text, text, date, date, jsonb)
from public, anon, service_role;
grant execute on function
  public.auth_role(), public.auth_org(), public.can_see_tx(uuid), public.can_see_org(uuid),
  public.verify_report(uuid, timestamptz), public.reopen_report(uuid), public.publish_report(uuid, timestamptz),
  public.record_repayment(uuid, numeric, text, uuid, numeric), public.reverse_repayment(uuid, text, uuid),
  public.outstanding_principal(public.transactions), public.record_evidence_access(uuid),
  public.update_transaction_details(uuid, uuid, uuid, text, numeric, text, text, date, date, jsonb)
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
alter table public.exchange_rates    enable row level security;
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

-- risk_alerts: read only; written by recalculate_risk and recalculate_price_alert. Prudent sees all; others only VERIFIED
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

-- exchange_rates: public figures, for anyone with a role here. No policy or grant lets a signed-in user write one.
drop policy if exists rates_read on public.exchange_rates;
create policy rates_read on public.exchange_rates for select to authenticated using (public.auth_role() is not null);

-- audit_log: prudent read; nobody writes directly
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated
  using (public.auth_role() = 'prudent');
