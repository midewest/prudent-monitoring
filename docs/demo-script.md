# Demo video script

For the 3 minute 51 second demo video. It was recorded on an offline copy of the database with the project's
real rules, so no test records reach the live system. Signing in and typing are sped up where nobody is
speaking. The narration is a synthetic voice: Google's Gemini speech model, voice "Kore".

## 0:00  Prudent Monitoring

Hi, and welcome to Prudent Monitoring. Here's the idea. When investors fund a business, they want to know what really happened with that money. So Prudent goes and checks, and investors only see what's been verified and published. One quick note: I'm running this on an offline copy, so no test records end up in the live system.

## 0:20  Prudent: the whole portfolio

Let's sign in as Prudent. This is the whole portfolio. Two hundred and ten million naira has gone out, thirty million has come back, and a hundred and eighty million is still outstanding. You can see how that splits between the two investors. And that outstanding figure is never typed in. It's worked out from the repayments, every single time.

## 0:42  1. Open Alpha

Let's open Alpha Commodities. They received a hundred million naira for sesame, and a hundred tonnes are expected. Nobody has verified anything yet, so there's no alert.

## 0:53  2. Draft a monitoring report

Say we've just been to the warehouse, and we only found eighty tonnes. So we write that up. It saves as a draft, and we attach the weighbridge ticket as evidence. That file goes into private storage, and the system checks what's actually inside it, not just its name.

## 1:14  A draft is invisible to the investor

Now, here's the important bit. This is Investor A, who funded Alpha, and there's nothing here. No report, no alert. And that isn't just the page hiding it. The database itself won't hand a draft to an investor.

## 1:33  3. Verify and publish

Back to Prudent. First we verify the report, which signs off exactly what's on the screen. Then we publish it. Before it goes out, we're told what's about to change. And once it's published, it can't be edited. Not even by us.

## 1:48  4. The alert is raised automatically

And look what just happened. Nobody created this alert. The moment we published, the verified volume became eighty tonnes, and the system flagged a twenty percent shortfall, against a limit of ten. It even shows its working. But notice, the money hasn't moved. This is about missing goods, not a financial loss.

## 2:06  5. Record a repayment

The money only moves when there's a repayment. So let's say Alpha pays back five million. We see the balance before and after, we confirm, and outstanding drops from eighty million to seventy five. If we got that wrong, we can't quietly delete it. We reverse it, give a reason, and both entries stay.

## 2:26  Commodity prices from Eurostat

This page brings in real commodity prices from Eurostat, the EU's statistics office. Sesame, soybeans and lithium carbonate, month by month. They're import averages, not Nigerian market prices, so we use them for context only. They never touch exposure or alerts. And anything simulated is clearly labelled.

## 2:45  Audit trail

Every change is also written down here. Who did it, when, and what changed. Nobody can edit this list, and nobody can delete from it.

## 2:58  6. Investor A: Alpha and Horizon

Let's go back to Investor A. Now the report is there, with its evidence, the alert, and the new balance. They can see Alpha and Horizon, their two investments, and they can't change a thing.

## 3:15  Investor B: Meridian only

Investor B only has Meridian. If they try Alpha's address directly, they get page not found, as if it never existed.

## 3:27  Alpha's own view

And this is Alpha's own view. They see their position and the same report, but we don't tell them who the investor is.

## 3:37  Prudent Monitoring

So that's Prudent Monitoring. It's built with Next.js, TypeScript and Supabase. The rules that matter live in the database, and there are more than five hundred and eighty automated tests behind it. Thanks for watching.
