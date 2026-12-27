# Prudent Monitoring: technical document

27 December 2026. Live app: <https://prudent-monitoring-indol.vercel.app>

## What it is

A web app in which Prudent records and verifies what financed businesses do with investor capital.
Investors and investees get read-only views of the verified picture and nothing else.

| Role | Can do |
|---|---|
| Prudent | Keep investee profiles, create, assign and correct transactions, agree milestones, draft, verify, publish and amend reports, upload evidence, record and reverse repayments, set recommendations, record agreed prices, update market data, read the audit trail |
| Investor | Read their own transactions, milestones, published reports and evidence, repayments, alerts, estimated profit, price exposure and history |
| Investee | The same for their own transactions, and which investor has access to them. They can't end that access |

## Stack

| Layer | Choice |
|---|---|
| App | Next.js 16 (App Router, Server Components, Server Actions), React 19, TypeScript |
| Interface | Tailwind CSS 4, shadcn/ui parts, Reddit Sans through `next/font` |
| Validation | Zod, on every form and on every outside answer |
| Data | Supabase: PostgreSQL with row-level security, Auth, private Storage |
| Tests | Vitest, with PGlite (PostgreSQL in process) and a throwaway PostgreSQL in Docker |
| Hosting | Vercel, region `dub1` (Dublin), beside the database in `eu-west-1`. Node 24 |

## How it fits together

- **Pages run on the server.** They query Supabase as the signed-in user, so row-level security decides
  what comes back. A page holds no list of what a role may see.
- **Writes that matter go through database functions** (publishing, repayments, reversals, prices). Each
  saves the change and its audit entry together, or neither.
- **The database enforces the rules for every role**, including its owner's ordinary queries: published
  reports can't change, repayments can't be edited or exceed the capital, the audit log can't be altered.
- **Milestones are measured, not ticked off.** A volume or repayment target is met when the verified figures
  reach it. Any other is completed by naming the published report that confirms it.
- **Money is computed, not stored.** Outstanding exposure is capital less repayments, worked out each time.
- **Alerts are raised by the database**, for a procurement shortfall or a fall in the market price, and each
  states its own arithmetic.
- **A published report is corrected by an amendment**, which names the original and says why. Both stay, and link to
  each other. An amendment to an old report can't replace a newer measurement.
- **Profit and price exposure are estimates**, worked out from the agreed prices, the verified volume and the latest
  market figure in naira. They are labelled as estimates and change no record.
- **Evidence files never have a shareable link.** The app's server checks access on every visit, records
  it, and sends the file itself.

Tables: `organizations`, `profiles`, `transactions`, `milestones`, `monitoring_reports`, `evidence_files`,
`repayments`, `risk_alerts`, `recommendations`, `commodity_prices`, `exchange_rates`, `audit_log`.

## Interface

One accent on near-black, white and grey. Green, amber and red mean status and nothing else, and always come
with an icon or words.

- **The answer first.** Each overview and transaction leads with outstanding exposure, then where it sits, what
  needs attention, and the records behind it.
- **Procurement as one scale:** verified volume, alert line and expected volume, so a shortfall explains itself.
- **The same frame everywhere:** navigation in a side rail, every section a titled panel, one task to a form.
- **Phones:** the rail becomes a bar and table rows become labelled blocks. There is a dark theme, and text
  contrast was measured in both.

## Integrations

| Service | Used for |
|---|---|
| Supabase Auth | Email and password sign-in, session cookies renewed on the server |
| Supabase Storage | Private evidence bucket, with type and size limits |
| Eurostat Comext (`DS-045409`) | Monthly EU import unit values for sesame, soybeans and lithium carbonate. Free to reuse with credit |
| IMF Primary Commodity Prices | The monthly world soybean price in US dollars. Commercial reuse needs the IMF's permission |
| European Commission, InforEuro | Official monthly exchange rates, to put both in naira. Free to reuse with credit |
| Vercel | Hosting |

Each commodity is compared with one reference at most: sesame with Eurostat's Nigerian-origin value, soybeans with
the IMF's price, and lithium with none, because carbonate isn't ore. A figure outside its expected range is held for
a person; a large move is flagged. Details in [commodity-prices.md](commodity-prices.md).

## AI tools used

- **Claude Code** (Anthropic) wrote the code, SQL, tests, interface and documents under the owner's
  direction, and checked them in a browser and in Docker.
- **Google Gemini** speaks the narration of the demo video, from a script written with Claude.
- **A second AI assistant** was used to review plans and results.

The owner made the decisions and typed every password and secret key.

## Actual hours

About **26 hours of active AI-assisted working time** from 24 to 27 December, counted from session
logs, ignoring gaps over 10 minutes. It is an estimate: time in the Supabase and Vercel dashboards and with
the second assistant isn't counted. It includes work on a tool for applying database changes that was
later set aside and isn't part of this repository.

The repository's history was committed at the end, on 26 and 27 December, so commit times don't show the order
or length of the work.

## Trade-offs

| Decision | Gained | Cost |
|---|---|---|
| Rules in the database, not only in the app | They hold whatever calls the database | A lot of SQL, and changes to live need care |
| Records are reversed or superseded, never edited | A history that can be trusted | A transaction's parties and capital can be corrected only until a report is published or a repayment recorded |
| Writes tested offline, not on live | No permanent test records in the real project | The first real upload is the first meeting with real Storage |
| Official statistics as the market price | Real, free, citable, and the same for everyone | Monthly, weeks late, and not Nigerian market prices |
| Price alerts compare naira prices | They match what the deal is worth in its own currency | A stronger naira can raise one while the world price is steady |
| Price updates on a button press | A person sees each result | Figures can go stale if nobody presses it |
| 4 MB per evidence file | Fits Vercel's request limit | Large scans must be reduced first |
| An agreed milestone can't be reworded or moved | A date can't slip quietly | A typing mistake means withdrawing it and adding another |

## Testing

| What | How | Result |
|---|---|---|
| Calculations, access rules, actions and page queries | Offline, against the project's real SQL | 785 of 785 |
| Simultaneous repayments, reversals, sign-offs, corrections, alerts and price updates | PostgreSQL in Docker | 39 of 39 |
| Types, lint, production build | `tsc`, ESLint, `next build` | Pass |
| Whether the tests notice a broken rule | Safeguards broken on purpose, 131 in all | All noticed, one only with its twin guard also removed |

## Known limitations

- **No second approval.** One person can verify, publish, record or reverse. Every entry names them.
- **No multi-factor sign-in and no rate limit of our own.** Supabase limits sign-in attempts.
- **Signing out ends the session in the app**, but a copied access token works against Supabase's API until
  it expires, within an hour by default, and only for what that user may see.
- **No screen for logins or investor organisations.** They are created by a script. Investee businesses have one.
- **It records money, it doesn't move it.** Nothing is checked against a bank, and a repayment has no
  field for the bank's date or reference.
- **Principal only, in naira.** No interest, fees or other currencies.
- **No notifications.** Alerts are seen on signing in.

More in [financial-operations.md](financial-operations.md), [hardening-checklist.md](hardening-checklist.md)
and [assessment-readiness.md](assessment-readiness.md).

## Path to production

1. **Separate environments:** a staging Supabase project, and automated tests on every push.
2. **Accounts:** invitations, per-person passwords, multi-factor sign-in, and a screen to add and remove
   users.
3. **Control:** a second approver for publishing and repayments.
4. **Operations:** point-in-time recovery, tested restores, error and uptime monitoring, rate limiting.
5. **Product:** bank references, interest and fees, email alerts, a scheduled price update, a local market price
   source, and the IMF's permission to use its prices commercially.
6. **Compliance:** a data protection review (Nigeria Data Protection Act), retention periods, and an
   independent security test.
