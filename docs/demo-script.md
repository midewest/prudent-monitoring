# Demo video script

For the 4 minute 47 second demo video. It was recorded on an offline copy of the database with the project's real rules,
so no test records reach the live system. The narration in the recording is a synthetic Windows voice. To use
your own voice instead, read each passage from its time.

## 0:00  Prudent Monitoring

This is Prudent Monitoring. Prudent records and verifies what financed businesses do with investor capital. Investors and investees see only what has been verified and published. This recording uses an offline copy of the database, with the project's real rules, so no test records reach the live system.

## 0:21  Prudent: the portfolio

Prudent signs in and sees the whole portfolio. Two hundred and ten million naira deployed, thirty million repaid, and one hundred and eighty million outstanding, split between two investors. Outstanding exposure is never stored. It is worked out from the repayments every time.

## 0:40  1. Open Alpha

Here is Alpha Commodities. One hundred million naira financed sesame, with one hundred tonnes expected. Nothing has been verified yet, so there is no alert.

## 0:53  2. Draft a monitoring report

After a warehouse visit, Prudent starts a monitoring report. Eighty tonnes were found. It is saved as a draft, and the weighbridge ticket is attached as evidence. The file goes into private storage, and its type is checked from its contents.

## 1:21  A draft is invisible to the investor

Before publishing, here is Investor A, who financed Alpha. There is no report, no verified volume and no alert. The database itself hides drafts from investors, not just the page.

## 1:49  3. Verify and publish

Back as Prudent. A report moves one way: draft, verified, then published. Verifying signs off exactly what is on screen. Publishing releases it to the investor and the investee, and a published report can never be changed.

## 2:06  4. The alert is raised automatically

Publishing did more than change a status. In one database transaction, the verified volume became eighty tonnes, and an alert was raised: a twenty percent shortfall against a ten percent threshold. The alert shows its own arithmetic. It measures goods, not money, so exposure has not moved.

## 2:28  5. Record a repayment

Exposure moves only with repayments. Alpha pays back five million naira. Before saving, the form shows the balance now and afterwards. Outstanding exposure drops from eighty million to seventy five million. A repayment cannot be edited or deleted. A mistake is reversed with a reason, and both entries stay on record.

## 2:52  Commodity reference from Eurostat

For the commodity price integration, Prudent updates from Eurostat, the European statistics office. These are real monthly import values for sesame, soybeans and lithium carbonate. They are averages from customs records, not Nigerian market prices, and they never change exposure or alerts. The sample record used for seeding is clearly marked as simulated.

## 3:17  Audit trail

The database writes every change to an audit trail: who did it, when, and what changed. Entries cannot be edited or removed.

## 3:37  6. Investor A: Alpha and Horizon

Investor A now sees the published position. Alpha and Horizon, the report and its evidence, the alert, the repayments and the new exposure. Everything is read only.

## 4:02  Investor B: Meridian only

Investor B sees only Meridian. Opening Alpha's address gives not found, exactly as if it did not exist.

## 4:23  Investee: Alpha's own view

Alpha, the investee, sees its own position too, without being told who the investor is.

## 4:33  Prudent Monitoring

Prudent Monitoring is built with Next.js, TypeScript and Supabase, with the business rules enforced in the database, and five hundred and eighty two automated tests. Thank you.
