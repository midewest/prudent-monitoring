import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { CREDIT, MarketReferenceDetails } from "@/components/market-reference";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Columns, Panel, Quiet } from "@/components/panel";
import { PriceTrend } from "@/components/price-trend";
import { ResetOnHide } from "@/components/reset-on-hide";
import { Table, Td, Th, Tr } from "@/components/table";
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
      <PageHeader title="Market references" actions={<ResetOnHide><UpdateButton /></ResetOnHide>}>
        What each commodity was worth per tonne on arrival in the EU, month by month. These are averages from customs records, not quoted or
        Nigerian prices. They are for information only, and never change exposure, repayments, risk alerts or reports.
      </PageHeader>
      <LastAttempt entry={history.entries.find((entry) => /\.update/.test(entry.action))} />

      <div className="mt-7 grid gap-6 lg:grid-cols-3">
        {references.map((market, i) => (
          <Panel key={REFERENCES[i].commodity} title={REFERENCES[i].commodity}>
            <MarketReferenceDetails
              market={market}
              chart={<PriceTrend points={figures.filter((f) => f.shown && f.series === seriesCode(REFERENCES[i])).slice(0, MONTHS_SHOWN).reverse()} />}
            />
          </Panel>
        ))}
      </div>

      <Columns
        main={(
          <>
            {figures.length > 0 && <Months figures={figures} revisions={revisions} />}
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
            {figures.length > 0 && (
              <Panel
                title="Withdrawn figures"
                note="Withdrawing takes a figure off display without saying Eurostat got it wrong. Nothing is deleted, and an update won't bring it back. If Eurostat publishes a different figure for that month, the new one is shown."
              >
                {withdrawn.length === 0
                  ? <p className="text-sm font-medium">None are withdrawn.</p>
                  : <ul className="border-t">{withdrawn.map((figure) => <Decision key={figure.id} figure={figure} replaced={!figures.includes(figure)} />)}</ul>}
                {withdrawable.length > 0 && (
                  <details className="mt-4 text-sm">
                    <summary className="w-fit cursor-pointer font-medium text-link outline-offset-2 focus-visible:outline-2">Withdraw a figure</summary>
                    <ResetOnHide>
                      <WithdrawForm groups={REFERENCES.map((reference) => ({
                        name: reference.commodity,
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
        {history.total === 0 ? <Quiet>No update has been tried yet.</Quiet> : <AuditTimeline entries={history.entries} />}
        {history.total > history.entries.length && <Quiet className="mt-6">The latest {history.entries.length} of {history.total}. The audit trail has them all.</Quiet>}
      </Panel>
    </>
  );
}

/** How the last try went. Kept apart from the age of the figures: a failed try doesn't make them older, or a good one newer. */
function LastAttempt({ entry }: { entry?: AuditEntry }) {
  if (!entry) return <Quiet className="mt-3">No update has been tried yet.</Quiet>;
  const failed = entry.action.endsWith("update_failed");
  const when = `${formatDateTime(entry.at)}, by ${entry.actor}`;
  if (!failed) return <Quiet className="mt-3">Last update: {when}.</Quiet>;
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
    <li className="border-b py-4 text-sm last:border-b-0">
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
    <Panel title="Monthly figures" flush>
      <Table label="Monthly figures, in euros per tonne">
        <thead><Tr><Th>Month</Th>{REFERENCES.map((reference) => <Th key={reference.commodity} amount>{heading(reference)}</Th>)}</Tr></thead>
        <tbody>
          {months.map(([month, row]) => (
            <Tr key={month}>
              <Td><span className="font-medium">{formatMonth(month)}</span></Td>
              {REFERENCES.map((reference) => {
                const figure = row.find((f) => f.series === seriesCode(reference));
                return (
                  <Td key={reference.commodity} amount label={heading(reference)}>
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
        Euros per tonne. The latest {Math.min(MONTHS_SHOWN, months.length)} months of {new Set(figures.map((f) => f.month)).size} saved.{" "}
        {revisions === 0 ? "Eurostat hasn't revised any of them since they were saved." : `Revisions by Eurostat since then: ${revisions}. The earlier versions are kept.`} {CREDIT}
      </p>
    </Panel>
  );
}

/** The battery reference is for one lithium compound, and says which. */
const heading = ({ commodity, product }: (typeof REFERENCES)[number]) => (product === "283691" ? "Lithium carbonate" : commodity);
