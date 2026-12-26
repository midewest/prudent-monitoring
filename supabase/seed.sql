-- Prudent Monitoring — seed data (fictional). Run AFTER schema.sql. Safe to re-run: it never
-- overwrites changes made since the first run.
-- Test auth users are created separately by scripts/seed-users.ts (Admin API).

insert into public.organizations (id, name, type) values
  ('11111111-1111-1111-1111-111111111111','Investor A','investor'),
  ('22222222-2222-2222-2222-222222222222','Investor B','investor'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Alpha Commodities','investee'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Horizon Trading','investee'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc','Meridian Minerals','investee')
on conflict (id) do nothing;

insert into public.transactions
  (id, investee_org_id, investor_org_id, commodity, capital_deployed, expected_volume, unit, deviation_threshold_pct) values
  ('a0000000-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','Sesame',  100000000, 100,  'MT',10),
  ('a0000000-0000-0000-0000-000000000002','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','11111111-1111-1111-1111-111111111111','Soybeans', 50000000, null, 'MT',10),
  ('a0000000-0000-0000-0000-000000000003','cccccccc-cccc-cccc-cccc-cccccccccccc','22222222-2222-2222-2222-222222222222','Lithium',  60000000, null, 'MT',10)
on conflict (id) do nothing;

insert into public.repayments (id, transaction_id, amount, idempotency_key) values
  ('b0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001',20000000,'b0000000-0000-0000-0000-000000000001'),
  ('b0000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000003',10000000,'b0000000-0000-0000-0000-000000000003')
on conflict (id) do nothing;

-- Alpha: 80 of 100 MT verified in a prior monitoring cycle. The report goes through the same
-- draft -> verified -> published steps as any other, and the 20% shortfall alert is raised by the
-- real trigger when the verified volume lands. Nothing here inserts an alert.
insert into public.monitoring_reports (id, transaction_id, summary, findings, reported_volume) values
  ('e0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001',
   'Warehouse inspection: 80 MT of sesame on site against 100 MT expected.',
   'Stock count and weighbridge records agree at 80 MT. The remaining 20 MT has not been procured.', 80)
on conflict (id) do nothing;
update public.monitoring_reports set status = 'verified', verified_at = now()
  where id = 'e0000000-0000-0000-0000-000000000001' and status = 'draft';
update public.monitoring_reports set status = 'published', published_at = now()
  where id = 'e0000000-0000-0000-0000-000000000001' and status = 'verified';
update public.transactions
  set actual_volume = 80, verified_report_id = 'e0000000-0000-0000-0000-000000000001'
  where id = 'a0000000-0000-0000-0000-000000000001' and verified_report_id is null;

-- Sample simulated price so the UI has data before the real integration runs.
insert into public.commodity_prices (id, commodity, price, currency, unit, source, is_simulated, observed_at) values
  ('d0000000-0000-0000-0000-000000000001','Soybeans',560.0000,'USD','MT','Simulated reference', true, now())
on conflict (id) do nothing;

-- Expected outcomes after seeding:
--   Investor A outstanding = (100m-20m) + 50m = 130m
--   Investor B outstanding = (60m-10m)        = 50m
--   Alpha has exactly one open alert (20% shortfall against a 10% threshold)
