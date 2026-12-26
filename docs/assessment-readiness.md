# Assessment readiness

26 December 2026. Target submission: today.

**Built and deployed** at <https://prudent-monitoring-indol.vercel.app>, with its environment variables set and
the commodity price change applied to the live database. The repository, technical document and video are
ready.

Left before submitting, because each needs a person to sign in or type a password:

1. **Sign in on live** as each of the four test accounts.
2. **Press "Update from Eurostat" once** on live, as Prudent. It saves the first real prices.
3. **Run the end-to-end tests against live** (see [Deployment configuration](#deployment-configuration)).

## Implemented requirements

| Requirement | State |
|---|---|
| Sign-in and three roles | Done |
| Create and assign transactions (Prudent) | Done |
| Monitoring reports: draft, verified, published | Done |
| Evidence uploads in a private bucket | Done |
| Exposure worked out from repayments, never stored | Done |
| Automatic, explained procurement alert | Done |
| Repayments that update exposure, and reversals | Done |
| Recommendations tied to published reports | Done |
| Investor and investee dashboards, read-only | Done |
| Audit log, readable trail and transaction history | Done |
| Seed data with the brief's figures | Done |
| One real commodity-price source | Done. On live, waiting for its first update |
| Deployed to Vercel | Done, in `dub1` |
| Milestones | Table only. Optional in the brief |

## Tested and untested

| What | How | Result |
|---|---|---|
| Calculations, access rules, every action and page query | Offline, against the project's real SQL | 587 of 587 pass |
| Simultaneous repayments, reversals, sign-offs, alerts and price updates | A throwaway PostgreSQL in Docker | 29 of 29 pass |
| Sign-in, isolation, refusals and pages over HTTP, against the live project | A local build. Reads, and requests that must be refused | 35 of 35 pass, before prices were added |
| The same, with four price checks added | A local build and the offline database | 39 of 39 pass |
| Fetching from the real Eurostat and saving the figures | In a browser, into the offline database | 102 figures saved, matching a separate check |
| Whether the tests notice a broken rule | 31 stage 4 safeguards broken on purpose | 30 noticed. The other is guarded twice, and was noticed once both guards were gone |
| Whether the tests notice a broken price rule | 70 price safeguards broken on purpose | All noticed |
| Upgrading live from stage 3 | Twice on a copy, then on live, comparing every record before and after | No record changed |
| The Alpha workflow, start to finish | In a browser, offline | Works as described below |

**Untested**

- **Successful writes on live, by design:** publishing, repayments, reversals, recommendations, and
  uploading or opening a real evidence file. This keeps permanent test records out of live. The offline
  stand-in for Supabase Storage is ours, so the first real upload and download will be the first time
  that path meets the real service.
- **Prices on live:** the real service-role key saving prices, and reaching Eurostat from Vercel.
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
- A transaction's capital, currency and parties can't be corrected after it is created.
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

The video follows a shorter path, set out in the demo script: an 80 MT report is drafted, verified and published,
the alert is raised, ₦5m is repaid, and each party signs in to see the result.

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
