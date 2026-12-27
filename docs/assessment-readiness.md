# Assessment readiness

27 December 2026.

**Built and deployed** at <https://prudent-monitoring-indol.vercel.app>, with its environment variables set.
Everything in this version is there: its database change, [release.sql](release.sql), was applied to the live database
on 27 December, after a backup. No earlier record changed.

Left before submitting, because each needs a person to sign in or type a password:

1. **Sign in on live** as each of the four test accounts.
2. **Press "Update market data" once** on live, as Prudent. It saves the first real prices, and raises Alpha's price
   alert.
3. **Run the end-to-end tests against live** (see [Deployment configuration](#deployment-configuration)).

## Implemented requirements

| Requirement | State |
|---|---|
| Sign-in and three roles | Done |
| Investee profiles, kept by Prudent | Done |
| Create and assign transactions (Prudent), with commercial activity and timeline | Done |
| Expected milestones, and progress against them for every party | Done |
| Investees see which investor has access, and can't end it | Done |
| Monitoring reports: draft, verified, published | Done |
| Published reports corrected by linked amendments, with a reason | Done |
| Evidence uploads in a private bucket | Done |
| Exposure worked out from repayments, never stored | Done |
| Automatic, explained procurement alert | Done |
| Repayments that update exposure, and reversals | Done |
| Recommendations tied to published reports | Done |
| Investor and investee dashboards, read-only | Done |
| Audit log, readable trail and transaction history | Done |
| Seed data with the brief's figures | Done |
| Real commodity prices | Done, from Eurostat and the IMF. On live, waiting for the first update |
| *Desirable:* historical price charts and trends | Done |
| *Desirable:* more than one market data source | Done: Eurostat, the IMF, and official exchange rates |
| *Desirable:* market price against the agreed purchase and projected selling prices | Done |
| *Desirable:* estimated profit and margin | Done |
| *Desirable:* commodity price exposure, by deal and by portfolio | Done |
| *Desirable:* automatic alerts for adverse price movements | Done |
| Deployed to Vercel | Done, in `dub1` |

## Tested and untested

| What | How | Result |
|---|---|---|
| Calculations, access rules, every action and page query | Offline, against the project's real SQL | 785 of 785 pass |
| Simultaneous repayments, reversals, sign-offs, corrections, alerts and price updates | A throwaway PostgreSQL in Docker | 39 of 39 pass |
| Sign-in, isolation, refusals and pages over HTTP, against the live project | A local build. Reads, and requests that must be refused | 35 of 35 pass, before prices were added |
| The same, brought up to this version | A local copy and the offline database | 39 of 39 pass. Not run on live yet |
| Fetching from the real Eurostat, IMF and European Commission, and saving the figures | In a browser, into the offline database | 102 prices, 35 prices and 72 rates saved |
| Whether the tests notice a broken rule | 31 stage 4 safeguards broken on purpose | 30 noticed. The other is guarded twice, and was noticed once both guards were gone |
| Whether the tests notice a broken price rule | 70 price safeguards broken on purpose | All noticed |
| Whether the tests notice a broken milestone, profile or correction rule | 22 of those safeguards broken on purpose | All noticed |
| Whether the tests notice a broken amendment or price alert rule | 8 of those safeguards broken on purpose | All noticed |
| Applying [release.sql](release.sql) | The restored backup of 25 December, in Docker, then on live | No record changed. On the copy, a failure at the end left nothing behind, and a second run was refused |
| Upgrading live from stage 3 | Twice on a copy, then on live, comparing every record before and after | No record changed |
| The Alpha workflow, start to finish | In a browser, offline | Works as described below |

**Untested**

- **Successful writes on live, by design:** publishing, repayments, reversals, recommendations, and
  uploading or opening a real evidence file. This keeps permanent test records out of live. The offline
  stand-in for Supabase Storage is ours, so the first real upload and download will be the first time
  that path meets the real service.
- **Prices on live:** the real service-role key saving prices, and reaching the three sources from Vercel.
- **Signing in on the deployed copy.** Its sign-in page loads, and every other area sends a signed-out visitor
  there.
- **Load and screen readers.** Pages were looked at in one browser, in the light theme, and the main ones in the
  dark theme. The main pages were measured at nine widths from 360 to 1920 pixels, and nothing was cut off.

## Security limitations

- Signing out ends the session in the app, but a copied access token works against Supabase's own API
  until it expires, by default within an hour. It is still limited to what that user may see.
- Evidence access is recorded by the app's download address only. Someone using their own token directly
  against Supabase Storage can open only what they may already see, but isn't logged.
- There is no second approval for repayments, reversals or publishing. Each entry names the person.
- There is no rate limit of our own and no multi-factor sign-in.
- The database owner (whoever holds the Supabase project) can remove the protections themselves.
- `SEED_PASSWORD` is shared by all four demo logins. Give it to the reviewer separately, and never in
  the repository.

Limits on the financial records are in [financial-operations.md](financial-operations.md), and on
evidence in [hardening-checklist.md](hardening-checklist.md).

## Remaining defects

No known defect in what is built. Known gaps:

- Investors and investees see when an alert was raised, last updated and closed, and why. They don't see
  each update in between. Prudent's audit trail has them all.
- A repayment has no field for the bank's date or reference.
- A transaction's capital and parties can't be corrected once a report is published or a repayment recorded.
- The seeded repayments show "Not known" as the person who recorded them, because a script did.

## Deployment configuration

| Setting | Value |
|---|---|
| Region | `dub1` (Dublin), beside the database. Vercel's default is Washington, D.C. |
| Node | 24.x, the version tested here |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Needed. Both are safe in the browser |
| `SUPABASE_SERVICE_ROLE_KEY` | Needed to update prices, and for nothing else. Add it as a Sensitive variable, for Production only, and never with a `NEXT_PUBLIC_` name. It starts with `sb_secret_`, or is the older key labelled `service_role`. Redeploy after changing it. If it is wrong, the update says so and the server log names the kind of key it holds |
| `SEED_PASSWORD` | **Don't add it to Vercel.** Only the seed script and the tests use it |
| Upload size | 4 MB per file. Vercel refuses requests over 4.5 MB |
| Supabase | Set the site URL to the Vercel address. Turn off public sign-up if it is on |
| After deploying | `npm run test:e2e` with `APP_URL` set to the Vercel address. Supabase limits sign-ins from one address, so leave five minutes between runs |

## Documentation and demonstration

Ready: the README (setup, design, limits), the [technical document](technical-document.md), the
[demo script](demo-script.md) and the video, which is handed over separately.

The video follows a shorter path, set out in the demo script: a transaction created, an 80 MT report drafted,
verified and published, the alert it raises, a recommendation, a milestone completed by that report, a ₦5m repayment,
an amendment to 85 MT, real market data with the profit, exposure and price alert it leads to, and each party signing
in to see the result.

The full workflow was demonstrated offline in this order:

1. Prudent drafts a 65 MT report on Alpha and attaches a weighbridge ticket. Investor A and Alpha can't
   see the report or open the file, before or after it is verified.
2. Prudent publishes. The verified volume goes from 80 to 65 MT and the open alert from 20% to 35%.
3. A repayment is entered as ₦50m instead of ₦5m. Exposure drops to ₦30m. It is reversed with a reason,
   exposure returns to ₦80m, and the right amount brings it to ₦75m.
4. Prudent adds a recommendation from the published report.
5. Raising the threshold to 40% closes the alert. It stays on the page with its reason.
6. The audit trail shows every step, including the attempts to open unpublished evidence.
7. Investor A and Alpha see the same position, read-only. Investor B sees only Meridian.
