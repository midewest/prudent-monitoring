import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { MarketReferenceDetails } from "@/components/market-reference";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Columns, Panel, Quiet } from "@/components/panel";
import { PriceTrend } from "@/components/price-trend";
import { ResetOnHide } from "@/components/reset-on-hide";
import { Table, Td, Th, Tr } from "@/components/table";
import { listAudit, type AuditEntry } from "@/lib/audit/data";
import { requireRole } from "@/lib/auth/access";
import { formatChange, formatDate, formatDateTime, formatMoney, formatMonth } from "@/lib/format";
import { getMarketReferences, getMarkets, listPrices, listRates, nameOf, nameOfSeries, type Figure } from "@/lib/prices/data";
import { marketFor } from "@/lib/prices/deal";
import { COMMODITIES, REFERENCES, seriesCode, SOURCES } from "@/lib/prices/references";
import { ReinstateForm, ReviewForm, UpdateButton, WithdrawForm } from "./price-forms";

export const metadata: Metadata = { title: "Market references" };
/** Seconds. An update asks its sources at the same time, each up to twice, and each try may take 15. */
export const maxDuration = 60;

const MONTHS_SHOWN = 12, HISTORY_SHOWN = 10;

export default function PricesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Prices />
    </Suspense>
  );
}

async function Prices() {
  await requireRole("prudent");
  const [references, markets, prices, rates, history] = await Promise.all([
    Promise.all(COMMODITIES.map((commodity) => getMarketReferences(commodity))).then((found) => found.flat()),
    getMarkets(COMMODITIES), listPrices(), listRates(), listAudit({ kind: "commodity_prices" }),
  ]);
  const { figures, revisions, toReview, reviewed, withdrawable, withdrawn, simulated } = prices;
  return (
    <>
      <PageHeader title="Market references" actions={<ResetOnHide><UpdateButton /></ResetOnHide>}>
        What each commodity was worth per tonne, month by month, from two official sources. None is a quoted or Nigerian price. They are used to estimate
        profit and to raise price alerts, and never change exposure, repayments or reports.
      </PageHeader>
      <LastAttempts entries={history.entries} />

      <div className="mt-7 grid gap-6 md:grid-cols-2 min-[100rem]:grid-cols-4">
        {references.map((found) => {
          const { reference } = found, series = seriesCode(reference);
          return (
            <Panel key={series} title={reference.commodity} action={<span className="text-sm text-muted-foreground">{SOURCES[reference.source].name}</span>}>
              <MarketReferenceDetails
                reference={found} market={reference.benchmark ? marketFor(markets, reference.commodity) : undefined}
                chart={<PriceTrend points={figures.filter((f) => f.shown && f.series === series).slice(0, MONTHS_SHOWN).reverse()} />}
              />
            </Panel>
          );
        })}
      </div>

      {figures.length > 0 && <Months figures={figures} revisions={revisions} />}

      <Columns
        main={(
          <>
            <Panel
              title="Waiting for review"
              note="Held figures are outside the range we expect, and stay hidden from investors and investees unless someone accepts them. Unusual changes are large moves from one figure to the next. They stay visible, marked as unreviewed, unless someone rejects them."
            >
              {toReview.length === 0
                ? <p className="text-sm font-medium">Nothing is waiting.</p>
                : <ul className="-mb-4 border-t">{toReview.map((figure) => <Decision key={figure.id} figure={figure} />)}</ul>}
            </Panel>
            {reviewed.length > 0 && (
              <Panel title="Reviewed"><ul className="-my-4">{reviewed.map((figure) => <Decision key={figure.id} figure={figure} />)}</ul></Panel>
            )}
          </>
        )}
        side={(
          <>
            <ExchangeRates rates={rates} />
            {figures.length > 0 && (
              <Panel
                title="Withdrawn figures"
                note="Withdrawing takes a figure off display without saying its source got it wrong. Nothing is deleted, and an update won't bring it back. If a different figure is published for that month, the new one is shown."
              >
                {withdrawn.length === 0
                  ? <p className="text-sm font-medium">None are withdrawn.</p>
                  : <ul className="border-t">{withdrawn.map((figure) => <Decision key={figure.id} figure={figure} replaced={!figures.includes(figure)} />)}</ul>}
                {withdrawable.length > 0 && (
                  <details className="mt-4 text-sm">
                    <summary className="w-fit cursor-pointer font-medium text-link outline-offset-2 focus-visible:outline-2">Withdraw a figure</summary>
                    <ResetOnHide>
                      <WithdrawForm groups={REFERENCES.map((reference) => ({
                        name: nameOf(reference),
                        figures: withdrawable.filter((f) => f.series === seriesCode(reference))
                          .map((f) => ({ id: f.id, label: `${formatMonth(f.month)}, ${formatMoney(f.price, f.currency)}` })),
                      }))} />
                    </ResetOnHide>
                  </details>
                )}
              </Panel>
            )}
            {simulated.length > 0 && (
              <Panel title="Simulated records" note="Made up for demonstration. They aren't market data, investors and investees can't see them, and they are never shown in place of a real figure.">
                <ul className="-mb-3 border-t text-sm">
                  {simulated.map((record) => (
                    <li key={record.id} className="border-b py-3 last:border-b-0">
                      <strong className="font-semibold">Simulated:</strong> {record.commodity}, {formatMoney(record.price, record.currency)} per {record.unit}. Source
                      recorded as “{record.source}”, added {formatDate(record.addedAt)}.
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </>
        )}
      />

      <Panel title="Update and review history" className="mt-6">
        {history.total === 0 ? <Quiet>No update has been tried yet.</Quiet> : <AuditTimeline entries={history.entries.slice(0, HISTORY_SHOWN)} />}
        {history.total > HISTORY_SHOWN && <Quiet className="mt-6">The latest {HISTORY_SHOWN} of {history.total}. The audit trail has them all.</Quiet>}
      </Panel>
    </>
  );
}

/** How the last try went at each source. Kept apart from the age of the figures: a failed try doesn't make them older, or a good one newer. */
function LastAttempts({ entries }: { entries: AuditEntry[] }) {
  const attempts = entries.filter((entry) => /updated?(_failed)?$/.test(entry.action));
  const latest = attempts.filter((entry, i) => i === attempts.findIndex((other) => other.metadata.source === entry.metadata.source));
  if (latest.length === 0) return <Quiet className="mt-3">No update has been tried yet.</Quiet>;
  const failed = latest.filter((entry) => entry.action.endsWith("_failed")), good = latest.find((entry) => !failed.includes(entry));
  const when = (entry: AuditEntry) => `${formatDateTime(entry.at)}, by ${entry.actor}`;
  return (
    <>
      {good && <Quiet className="mt-3">Last update: {when(good)}.</Quiet>}
      {failed.map((entry) => (
        <p key={entry.id} className="mt-3 max-w-2xl text-sm">
          <strong className="font-semibold text-destructive">{entry.metadata.failure === "invalid" ? "Last update rejected" : "Last update failed"}:</strong> {when(entry)}, from {String(entry.metadata.source)}.{" "}
          {((entry.metadata.problems ?? []) as { problem: string }[])[0]?.problem} No figure from there was changed.
        </p>
      ))}
    </>
  );
}

/** The rates that put a reference price into naira, so anyone can check a conversion. */
function ExchangeRates({ rates }: { rates: Awaited<ReturnType<typeof listRates>> }) {
  const months = [...Map.groupBy(rates, (rate) => rate.month)].slice(0, 6)
    .map(([month, row]) => ({ month, euro: row.find((r) => r.currency === "NGN")?.per_euro, dollars: row.find((r) => r.currency === "USD")?.per_euro }));
  return (
    <Panel title="Exchange rates" note="Official monthly rates, used only to compare a reference price with prices agreed in naira.">
      {months.length === 0
        ? <p className="text-sm font-medium">None are saved yet.</p>
        : (
          <>
            <dl className="border-t text-sm">
              {months.map(({ month, euro, dollars }) => (
                <div key={month} className="flex justify-between gap-4 border-b py-3">
                  <dt>{formatMonth(month.slice(0, 7))}</dt>
                  <dd className="text-right tabular-nums">
                    {euro === undefined ? "No naira rate" : `${formatMoney(euro, "NGN")} to €1`}
                    {euro !== undefined && dollars !== undefined && <span className="block text-muted-foreground">{formatMoney(euro / dollars, "NGN")} to US$1</span>}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-muted-foreground">Source: {rates[0].source}.</p>
          </>
        )}
    </Panel>
  );
}

/** A figure someone has to decide on, or already has. */
function Decision({ figure, replaced }: { figure: Figure; replaced?: boolean }) {
  const { implausible, unusual, change, decision, withdrawnAt } = figure;
  const text = `figure-${figure.id}`;
  return (
    <li className="border-b py-4 text-sm last:border-b-0">
      <div id={text}>
        <p className="font-medium">
          {nameOfSeries(figure.series)}, {formatMonth(figure.month)}: {formatMoney(figure.price, figure.currency)} per tonne
        </p>
        <ul className="mt-1 text-muted-foreground">
          {implausible && <li>Held: outside the range we expect.</li>}
          {unusual && change !== null && <li>Unusual change: {formatChange(change)} on the previous figure.</li>}
          {decision && <li>{decision === "accepted" ? "Accepted" : "Rejected"}{figure.reviewedAt && ` on ${formatDate(figure.reviewedAt)}`}.</li>}
          {withdrawnAt && <li>Withdrawn on {formatDate(withdrawnAt)}.</li>}
          {replaced && <li>A later release has replaced it.</li>}
          <li>{figure.shown ? "Investors and investees can see it." : "Investors and investees can't see it."}</li>
        </ul>
      </div>
      <details className="mt-2">
        <summary className="w-fit cursor-pointer font-medium text-link outline-offset-2 focus-visible:outline-2">
          {withdrawnAt ? "Reinstate this figure" : decision ? "Change this decision" : "Accept or reject"}
        </summary>
        <ResetOnHide>
          {withdrawnAt
            ? <ReinstateForm id={figure.id} describedBy={text} />
            : <ReviewForm key={decision} id={figure.id} from={decision} describedBy={text} />}
        </ResetOnHide>
      </details>
    </li>
  );
}

function Months({ figures, revisions }: { figures: Figure[]; revisions: number }) {
  const months = [...Map.groupBy(figures, (figure) => figure.month)].slice(0, MONTHS_SHOWN);
  return (
    <Panel title="Monthly figures" flush className="mt-6">
      <Table label="Monthly figures per tonne">
        <thead><Tr><Th>Month</Th>{REFERENCES.map((reference) => <Th key={seriesCode(reference)} amount>{nameOf(reference)}</Th>)}</Tr></thead>
        <tbody>
          {months.map(([month, row]) => (
            <Tr key={month}>
              <Td><span className="font-medium">{formatMonth(month)}</span></Td>
              {REFERENCES.map((reference) => {
                const figure = row.find((f) => f.series === seriesCode(reference));
                return (
                  <Td key={seriesCode(reference)} amount label={nameOf(reference)}>
                    <span>
                      {figure ? formatMoney(figure.price, figure.currency) : <span className="text-muted-foreground">None</span>}
                      {figure && (figure.withdrawnAt || figure.implausible || figure.unusual) && (
                        <span className="block text-muted-foreground">
                          {figure.withdrawnAt ? "Withdrawn" : figure.decision === "rejected" ? "Rejected" : figure.implausible && figure.decision === null ? "Held" : "Unusual change"}
                        </span>
                      )}
                    </span>
                  </Td>
                );
              })}
            </Tr>
          ))}
        </tbody>
      </Table>
      <p className="border-t bg-muted px-5 py-4 text-xs text-muted-foreground sm:px-6">
        Per tonne, in the currency each source uses. The latest {Math.min(MONTHS_SHOWN, months.length)} months of {new Set(figures.map((f) => f.month)).size} saved.{" "}
        {revisions === 0 ? "None has been revised by its source since it was saved." : `Revisions by the sources since then: ${revisions}. The earlier versions are kept.`} Sources: {SOURCES.eurostat.saved}; {SOURCES.imf.saved}.
      </p>
    </Panel>
  );
}
