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

-- Fictional, like everything here. Only fills a profile nobody has written yet.
update public.organizations o set sector = p.sector, location = p.location, registration_number = p.registration,
    contact_name = p.contact, contact_email = p.email
  from (values
    ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid, 'Agricultural commodities', 'Kano, Kano State', 'RC 0000001', 'Amina Bello', 'operations@alpha.example'),
    ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'::uuid, 'Commodity trading', 'Makurdi, Benue State', 'RC 0000002', 'Terver Ade', 'trading@horizon.example'),
    ('cccccccc-cccc-cccc-cccc-cccccccccccc'::uuid, 'Mining', 'Keffi, Nasarawa State', 'RC 0000003', 'Halima Musa', 'projects@meridian.example')
  ) as p(id, sector, location, registration, contact, email)
  where o.id = p.id and num_nonnulls(o.sector, o.location, o.registration_number, o.contact_name, o.contact_email) = 0;

insert into public.transactions
  (id, investee_org_id, investor_org_id, commodity, capital_deployed, expected_volume, unit, deviation_threshold_pct) values
  ('a0000000-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','Sesame',  100000000, 100,  'MT',10),
  ('a0000000-0000-0000-0000-000000000002','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','11111111-1111-1111-1111-111111111111','Soybeans', 50000000, null, 'MT',10),
  ('a0000000-0000-0000-0000-000000000003','cccccccc-cccc-cccc-cccc-cccccccccccc','22222222-2222-2222-2222-222222222222','Lithium',  60000000, null, 'MT',10)
on conflict (id) do nothing;

update public.transactions t set commercial_activity = d.activity, starts_on = d.starts_on, ends_on = d.ends_on
  from (values
    ('a0000000-0000-0000-0000-000000000001'::uuid, 'Buy sesame from growers in Kano and Jigawa, store it in a bonded warehouse and sell it for export.', date '2026-10-01', date '2027-06-30'),
    ('a0000000-0000-0000-0000-000000000002'::uuid, 'Buy soybeans in Benue at harvest and sell them to crushing plants.', date '2026-11-16', date '2027-07-31'),
    ('a0000000-0000-0000-0000-000000000003'::uuid, 'Mine and sort lithium ore in Nasarawa for sale to a licensed exporter.', date '2026-10-15', date '2027-10-15')
  ) as d(id, activity, starts_on, ends_on)
  where t.id = d.id and num_nonnulls(t.commercial_activity, t.starts_on, t.ends_on) = 0;

-- What each deal was planned on, in naira per tonne. Only fills prices nobody has recorded yet.
update public.transactions t set purchase_price = p.purchase, selling_price = p.selling, other_costs = p.costs, priced_on = p.priced_on
  from (values
    ('a0000000-0000-0000-0000-000000000001'::uuid,  940000, 1350000, 60000, date '2026-09-15'),
    ('a0000000-0000-0000-0000-000000000002'::uuid,  560000,  690000, 40000, date '2026-10-30'),
    ('a0000000-0000-0000-0000-000000000003'::uuid,  380000,  520000, 45000, date '2026-10-01')
  ) as p(id, purchase, selling, costs, priced_on)
  where t.id = p.id and t.priced_on is null;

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

-- Milestones agreed for each transaction. Those with a target are met, or not, by the figures above.
-- Alpha's first is confirmed by the report, through the same rule as any other.
insert into public.milestones (id, transaction_id, title, due_date, target_volume, target_repaid) values
  ('f0000000-0000-0000-0000-000000000011','a0000000-0000-0000-0000-000000000001','Warehouse secured and first stock received','2026-11-30',null,null),
  ('f0000000-0000-0000-0000-000000000012','a0000000-0000-0000-0000-000000000001','All sesame procured','2026-12-15',100,null),
  ('f0000000-0000-0000-0000-000000000013','a0000000-0000-0000-0000-000000000001','First repayment','2026-12-20',null,20000000),
  ('f0000000-0000-0000-0000-000000000014','a0000000-0000-0000-0000-000000000001','Half of the principal repaid','2027-03-31',null,50000000),
  ('f0000000-0000-0000-0000-000000000015','a0000000-0000-0000-0000-000000000001','Principal repaid in full','2027-06-30',null,100000000),
  ('f0000000-0000-0000-0000-000000000021','a0000000-0000-0000-0000-000000000002','Supply agreements signed with growers','2027-01-15',null,null),
  ('f0000000-0000-0000-0000-000000000022','a0000000-0000-0000-0000-000000000002','First repayment','2027-03-31',null,15000000),
  ('f0000000-0000-0000-0000-000000000023','a0000000-0000-0000-0000-000000000002','Principal repaid in full','2027-07-31',null,50000000),
  ('f0000000-0000-0000-0000-000000000031','a0000000-0000-0000-0000-000000000003','First repayment','2026-12-18',null,10000000),
  ('f0000000-0000-0000-0000-000000000032','a0000000-0000-0000-0000-000000000003','Sorting plant in operation','2027-02-26',null,null),
  ('f0000000-0000-0000-0000-000000000033','a0000000-0000-0000-0000-000000000003','Principal repaid in full','2027-10-15',null,60000000)
on conflict (id) do nothing;
update public.milestones set status = 'completed', completed_on = '2026-11-27', report_id = 'e0000000-0000-0000-0000-000000000001'
  where id = 'f0000000-0000-0000-0000-000000000011' and status = 'pending' and status_by is null and status_at = created_at;

-- Sample simulated price so the UI has data before the real integration runs.
insert into public.commodity_prices (id, commodity, price, currency, unit, source, is_simulated, observed_at) values
  ('d0000000-0000-0000-0000-000000000001','Soybeans',560.0000,'USD','MT','Simulated reference', true, now())
on conflict (id) do nothing;

-- Expected outcomes after seeding:
--   Investor A outstanding = (100m-20m) + 50m = 130m
--   Investor B outstanding = (60m-10m)        = 50m
--   Alpha has exactly one open alert (20% shortfall against a 10% threshold). A second, for the fall in the price of
--   sesame, is raised by the real trigger once market data has been fetched.
