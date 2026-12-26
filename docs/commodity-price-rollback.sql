-- Takes the commodity-price rules back out. For use only while no real price has been saved: it checks,
-- and changes nothing if one has. After that, pause updates instead (see commodity-prices.md, "Going back").
-- It is one transaction: if anything fails, nothing is changed.
--
-- The simulated row, the audit log and every other table are untouched. Two things are deliberately not put
-- back, because the database is safer without them:
--   1. The right to add or change prices directly. It left no audit entry.
--   2. The old rule that let every signed-in user read every price. Investors and investees could then read
--      the simulated row through the API.
begin;
set local lock_timeout = '10s';
lock table public.commodity_prices in access exclusive mode;

-- Check first. Note every value the saved prices have.
do $$ begin
  if to_regprocedure('private.guard_price()') is null then
    raise exception 'The price rules are not there, so there is nothing to take out';
  end if;
  if exists (select from public.commodity_prices where not is_simulated) then
    raise exception 'Real prices are saved. Pause updates instead: this would strip them of their source';
  end if;
  perform set_config('price_change.before', (select coalesce(jsonb_object_agg(id, to_jsonb(p)), '{}')::text from public.commodity_prices p), true);
end $$;

drop function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text);
drop function public.review_price(uuid, uuid, text, text, text);
drop function public.set_price_withdrawn(uuid, uuid, boolean, text);
drop policy prices_read on public.commodity_prices;
create policy prices_read on public.commodity_prices for select to authenticated
  using (public.auth_role() = 'prudent' or (not is_simulated and public.auth_role() is not null));
drop trigger trg_guard_price on public.commodity_prices;
drop trigger trg_no_truncate on public.commodity_prices;
drop function private.guard_price();
drop index public.idx_prices_release;
alter table public.commodity_prices
  drop constraint price_has_its_source, drop constraint price_is_the_published_figure, drop constraint price_review_is_complete,
  drop column is_published, drop column series_code, drop column description, drop column source_url, drop column published_at,
  drop column trade_value, drop column trade_quantity, drop column change_pct, drop column implausible, drop column unusual_move,
  drop column review_decision, drop column reviewed_at, drop column withdrawn_at;

-- Check last: the same prices are saved, and every value they still have is unchanged.
do $$
declare v_before jsonb := current_setting('price_change.before')::jsonb; v_same int;
begin
  select count(*) into v_same from public.commodity_prices p where (v_before -> p.id::text) @> to_jsonb(p);
  if v_same <> (select count(*) from public.commodity_prices) or v_same <> (select count(*) from jsonb_object_keys(v_before)) then
    raise exception 'A saved price changed. Nothing has been taken out';
  end if;
end $$;
commit;
