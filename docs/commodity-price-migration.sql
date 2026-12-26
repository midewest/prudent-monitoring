-- Adds real commodity prices to a database that is on the rules of 24 December 2026.
-- Everything between the two checks is word for word what supabase/schema.sql says, apart from three lines
-- that schema.sql does as part of a longer list. It is one transaction: if anything fails, nothing is applied.
begin;
set local lock_timeout = '10s';
lock table public.commodity_prices in access exclusive mode;

-- Check first: not applied already, and only simulated prices are saved. Note every value they have.
do $$ begin
  if to_regprocedure('private.guard_price()') is not null then
    raise exception 'This has been applied already';
  end if;
  if exists (select from public.commodity_prices where not is_simulated) then
    raise exception 'A price that is not simulated is saved. Look at it before going on';
  end if;
  perform set_config('price_change.before', (select coalesce(jsonb_object_agg(id, to_jsonb(p)), '{}')::text from public.commodity_prices p), true);
end $$;

-- ========================= Columns and constraints =========================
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

-- ========================= Functions and triggers =========================
create trigger trg_no_truncate before truncate on public.commodity_prices
  for each statement execute function private.audit_is_append_only();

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

-- ========================= Who may do what =========================
revoke insert on public.commodity_prices from authenticated;
revoke insert, update on public.commodity_prices from service_role;
revoke all on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text), public.review_price(uuid, uuid, text, text, text),
  public.set_price_withdrawn(uuid, uuid, boolean, text)
from public, anon, authenticated;
grant execute on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text), public.review_price(uuid, uuid, text, text, text),
  public.set_price_withdrawn(uuid, uuid, boolean, text)
to service_role;

-- commodity_prices: investors and investees read real, published figures. Prudent also reads the held,
-- rejected, withdrawn and simulated ones. Nobody signed in can write: there is no policy for it and no grant.
drop policy if exists prices_read on public.commodity_prices;
create policy prices_read on public.commodity_prices for select to authenticated
  using (public.auth_role() = 'prudent' or (is_published and public.auth_role() is not null));
drop policy if exists prices_write on public.commodity_prices;

-- Check last: the same prices are saved, every value they had is unchanged, and none is published.
do $$
declare v_before jsonb := current_setting('price_change.before')::jsonb; v_same int;
begin
  select count(*) into v_same from public.commodity_prices p where to_jsonb(p) @> (v_before -> p.id::text) and not p.is_published;
  if v_same <> (select count(*) from public.commodity_prices) or v_same <> (select count(*) from jsonb_object_keys(v_before)) then
    raise exception 'A saved price changed. Nothing has been applied';
  end if;
end $$;
commit;
