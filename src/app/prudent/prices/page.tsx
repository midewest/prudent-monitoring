import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { CREDIT, MarketReferenceDetails } from "@/components/market-reference";
import { PageLoading } from "@/components/page-loading";
import { PriceTrend } from "@/components/price-trend";
import { ResetOnHide } from "@/components/reset-on-hide";
import { Table, Td, Th } from "@/components/table";
import { listAudit, type AuditEntry } from "@/lib/audit/data";
import { requireRole } from "@/lib/auth/access";
import { formatChange, formatDate, formatDateTime, formatMoney, formatMonth } from "@/lib/format";
import { commodityOf, getMarketReference, listPrices, type Figure } from "@/lib/prices/data";
import { REFERENCES, seriesCode } from "@/lib/prices/references";
import { ReinstateForm, ReviewForm, UpdateButton, WithdrawForm } from "./price-forms";

export const metadata: Metadata = { title: "Market references" };
/** Seconds. An update may ask Eurostat twice, and each try may take 15. */
export const maxDuration = 60;

const MONTHS_SHOWN = 12;

export default function PricesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Prices />
    </Suspense>
  );
}

async function Prices() {
  await requireRole("prudent");
  const [references, prices, history] = await Promise.all([
    Promise.all(REFERENCES.map(({ commodity }) => getMarketReference(commodity))), listPrices(), listAudit({ kind: "commodity_prices", size: 10 }),
  ]);
  const { figures, revisions, toReview, reviewed, withdrawable, withdrawn, simulated } = prices;
  return (
    <>
      <h1 className="text-2xl font-semibold">Market references</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        What each commodity was worth per tonne on arrival in the EU, month by month. These are averages from customs records, not quoted or
        Nigerian prices. They are for information only, and never change exposure, repayments, risk alerts or reports.
      </p>
      <div className="mt-6"><ResetOnHide><UpdateButton /></ResetOnHide></div>
      <LastAttempt entry={history.entries.find((entry) => /\.update/.test(entry.action))} />

      <div className="mt-10 grid gap-5 lg:grid-cols-3">
        {references.map((market, i) => (
          <section key={REFERENCES[i].commodity} className="card p-6">
            <h2 className="text-lg font-semibold">{REFERENCES[i].commodity}</h2>
            <PriceTrend values={figures.filter((f) => f.shown && f.series === seriesCode(REFERENCES[i])).slice(0, MONTHS_SHOWN).map((f) => f.price).reverse()} />
            <MarketReferenceDetails market={market} />
          </section>
        ))}
      </div>

      <section className="mt-12">
        <h2 className="text-lg font-semibold">Waiting for review</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Held figures are outside the range we expect, and stay hidden from investors and investees unless someone accepts them. Unusual changes
          are large moves from one figure to the next. They stay visible, marked as unreviewed, unless someone rejects them.
        </p>
        {toReview.length === 0
          ? <p className="mt-3 text-sm">Nothing is waiting.</p>
          : <ul className="mt-3 border-t">{toReview.map((figure) => <Decision key={figure.id} figure={figure} />)}</ul>}
      </section>

      {figures.length > 0 && <Months figures={figures} revisions={revisions} />}

      {reviewed.length > 0 && (
        <section className="mt-12">
          <h2 className="text-lg font-semibold">Reviewed</h2>
          <ul className="mt-3 border-t">{reviewed.map((figure) => <Decision key={figure.id} figure={figure} />)}</ul>
        </section>
      )}

      {figures.length > 0 && (
        <section className="mt-12">
          <h2 className="text-lg font-semibold">Withdrawn figures</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Withdrawing takes a figure off display without saying Eurostat got it wrong. Nothing is deleted, and an update won&apos;t bring it back.
            If Eurostat publishes a different figure for that month, the new one is shown.
          </p>
          {withdrawn.length === 0
            ? <p className="mt-3 text-sm">None are withdrawn.</p>
            : <ul className="mt-3 border-t">{withdrawn.map((figure) => <Decision key={figure.id} figure={figure} replaced={!figures.includes(figure)} />)}</ul>}
          {withdrawable.length > 0 && (
            <details className="mt-4 text-sm">
              <summary className="w-fit cursor-pointer text-link outline-offset-2 focus-visible:outline-2">Withdraw a figure</summary>
              <ResetOnHide>
                <WithdrawForm groups={REFERENCES.map((reference) => ({
                  name: reference.commodity,
                  figures: withdrawable.filter((f) => f.series === seriesCode(reference))
                    .map((f) => ({ id: f.id, label: `${formatMonth(f.month)}, ${formatMoney(f.price, f.currency)}` })),
                }))} />
              </ResetOnHide>
            </details>
          )}
        </section>
      )}

      {simulated.length > 0 && (
        <section className="mt-12 max-w-2xl">
          <h2 className="text-lg font-semibold">Simulated records</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Made up for demonstration. They aren&apos;t market data, investors and investees can&apos;t see them, and they are never shown in place of a real figure.
          </p>
          <ul className="mt-3 border-t text-sm">
            {simulated.map((record) => (
              <li key={record.id} className="border-b py-3">
                <strong className="font-semibold">Simulated:</strong> {record.commodity}, {formatMoney(record.price, record.currency)} per {record.unit}. Source
                recorded as “{record.source}”, added {formatDate(record.addedAt)}.
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-12">
        <h2 className="text-lg font-semibold">Update and review history</h2>
        {history.total === 0
          ? <p className="mt-3 text-sm text-muted-foreground">No update has been tried yet.</p>
          : <AuditTimeline entries={history.entries} />}
        {history.total > history.entries.length && <p className="mt-4 text-sm text-muted-foreground">The latest {history.entries.length} of {history.total}. The audit trail has them all.</p>}
      </section>
    </>
  );
}

/** How the last try went. Kept apart from the age of the figures: a failed try doesn't make them older, or a good one newer. */
function LastAttempt({ entry }: { entry?: AuditEntry }) {
  if (!entry) return <p className="mt-3 text-sm text-muted-foreground">No update has been tried yet.</p>;
  const failed = entry.action.endsWith("update_failed");
  const when = `${formatDateTime(entry.at)}, by ${entry.actor}`;
  if (!failed) return <p className="mt-3 text-sm text-muted-foreground">Last update: {when}.</p>;
  const [problem] = (entry.metadata.problems ?? []) as { problem: string }[];
  return (
    <p className="mt-3 max-w-2xl text-sm">
      <strong className="font-semibold text-destructive">{entry.metadata.failure === "invalid" ? "Last update rejected" : "Last update failed"}:</strong> {when}. {problem?.problem} No
      saved figure was changed.
    </p>
  );
}

/** A figure someone has to decide on, or already has. */
function Decision({ figure, replaced }: { figure: Figure; replaced?: boolean }) {
  const { implausible, unusual, change, decision, withdrawnAt } = figure;
  const text = `figure-${figure.id}`;
  return (
    <li className="border-b py-4 text-sm">
      <div id={text}>
        <p className="font-medium">
          {commodityOf(figure.series)}, {formatMonth(figure.month)}: {formatMoney(figure.price, figure.currency)} per tonne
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
      {withdrawnAt
        ? (
          <details className="mt-2">
            <summary className="w-fit cursor-pointer text-link outline-offset-2 focus-visible:outline-2">Reinstate this figure</summary>
            <ResetOnHide><ReinstateForm id={figure.id} describedBy={text} /></ResetOnHide>
          </details>
        )
        : decision
        ? (
          <details className="mt-2">
            <summary className="w-fit cursor-pointer text-link outline-offset-2 focus-visible:outline-2">Change this decision</summary>
            <ResetOnHide><ReviewForm key={decision} id={figure.id} from={decision} describedBy={text} /></ResetOnHide>
          </details>
        )
        : <ResetOnHide><ReviewForm id={figure.id} from={null} describedBy={text} /></ResetOnHide>}
    </li>
  );
}

function Months({ figures, revisions }: { figures: Figure[]; revisions: number }) {
  const months = [...Map.groupBy(figures, (figure) => figure.month)].slice(0, MONTHS_SHOWN);
  return (
    <section className="mt-12">
      <h2 className="text-lg font-semibold">Monthly figures</h2>
      <Table label="Monthly figures, in euros per tonne">
        <thead><tr><Th>Month</Th>{REFERENCES.map(({ commodity, product }) => <Th key={commodity} amount>{product === "283691" ? "Lithium carbonate" : commodity}</Th>)}</tr></thead>
        <tbody>
          {months.map(([month, row]) => (
            <tr key={month}>
              <Td>{formatMonth(month)}</Td>
              {REFERENCES.map((reference) => {
                const figure = row.find((f) => f.series === seriesCode(reference));
                return (
                  <Td key={reference.commodity} amount>
                    {figure ? formatMoney(figure.price, figure.currency) : <span className="text-muted-foreground">None</span>}
                    {figure && (figure.withdrawnAt || figure.implausible || figure.unusual) && (
                      <span className="block text-muted-foreground">
                        {figure.withdrawnAt ? "Withdrawn" : figure.decision === "rejected" ? "Rejected" : figure.implausible && figure.decision === null ? "Held" : "Unusual change"}
                      </span>
                    )}
                  </Td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        Euros per tonne. The latest {Math.min(MONTHS_SHOWN, months.length)} months of {new Set(figures.map((f) => f.month)).size} saved.{" "}
        {revisions === 0 ? "Eurostat hasn't revised any of them since they were saved." : `Revisions by Eurostat since then: ${revisions}. The earlier versions are kept.`} {CREDIT}
      </p>
    </section>
  );
}
