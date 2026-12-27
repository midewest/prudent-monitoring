import type { Alert } from "@/lib/alerts/data";
import { formatDate, formatNaira, formatVolume } from "@/lib/format";
import type { Milestone } from "@/lib/milestones/data";
import type { Recommendation } from "@/lib/recommendations/data";
import { STATUS_LABEL } from "@/lib/recommendations/status";
import type { ListedReport } from "@/lib/reports/data";
import type { Transaction } from "@/lib/transactions/data";

export type HistoryEvent = {
  id: string; at: string; title: string;
  text?: string | null;
  /** The published report to link the text to. */
  reportId?: string;
  changes?: { label: string; to: string }[];
};

/**
 * A transaction's history for its investor and investee. They can't read the audit log, so this is put
 * together only from records that row-level security already lets them see: no drafts, no refused
 * attempts, and no names of Prudent staff.
 */
export function transactionHistory({ transaction, reports, alerts, recommendations, milestones }: {
  transaction: Transaction; reports: ListedReport[]; alerts: Alert[]; recommendations: Recommendation[]; milestones: Milestone[];
}): HistoryEvent[] {
  const { unit, repayments } = transaction;
  // In the order these follow from one another when they happen in the same moment.
  const events: HistoryEvent[] = [
    { id: transaction.id, at: transaction.createdAt, title: "Transaction created", changes: [{ label: "Capital", to: formatNaira(transaction.capitalDeployed) }] },
    ...reports.flatMap((report) => (report.publishedAt ? [{
      id: report.id, at: report.publishedAt, title: report.amendsId ? "Amended monitoring report published" : "Monitoring report published", text: report.summary ?? "No summary", reportId: report.id,
      changes: [
        ...(report.amendmentReason === null ? [] : [{ label: "Why it was amended", to: report.amendmentReason }]),
        ...(report.reportedVolume === null ? [] : [{ label: "Verified volume", to: formatVolume(report.reportedVolume, unit) }]),
      ],
    }] : [])),
    ...repayments.map((entry) => ({
      id: entry.id, at: entry.recordedAt, title: entry.reverses ? "Repayment reversed" : "Repayment recorded",
      changes: [{ label: "Amount", to: formatNaira(entry.amount) }, ...(entry.reverses ? [{ label: "Reason", to: entry.reverses.reason ?? "" }] : [])],
    })),
    ...alerts.flatMap((alert) => {
      const why = [{ label: "Why", to: alert.explanation }];
      return [
        // An alert keeps only its latest explanation, so it is quoted here only if it is still the first one.
        { id: `${alert.id} raised`, at: alert.raisedAt, title: "Risk alert raised", changes: alert.open && !alert.updatedAt ? why : [] },
        ...(alert.updatedAt ? [{ id: `${alert.id} updated`, at: alert.updatedAt, title: "Open risk alert updated", changes: why }] : []),
        ...(alert.closed ? [{ id: `${alert.id} closed`, at: alert.closed.at, title: "Risk alert closed", changes: [{ label: "Why", to: alert.closed.why ?? "" }] }] : []),
      ];
    }),
    ...recommendations.flatMap((item) => [
      { id: item.id, at: item.added.at, title: "Recommendation added", text: item.text },
      ...(item.moved ? [{ id: `${item.id} moved`, at: item.moved.at, title: `Recommendation ${STATUS_LABEL[item.status].toLowerCase()}`, text: item.text }] : []),
    ]),
    // Agreeing one isn't listed, as the milestones themselves are. A target that is met has its own entry already.
    ...milestones.flatMap((item): HistoryEvent[] => (item.status === "pending" ? [] : [{
      id: item.id, at: item.movedAt, title: `Milestone ${item.status}`, text: item.title,
      changes: item.completedOn ? [{ label: "Completed", to: formatDate(item.completedOn) }] : [],
    }])),
  ];
  // A publication and the alert it raises are saved together, a moment apart. Newest first, to the second,
  // then consequences above their causes.
  const second = (event: HistoryEvent) => Math.floor(Date.parse(event.at) / 1000);
  return events
    .map((event, order) => ({ event, order }))
    .sort((a, b) => second(b.event) - second(a.event) || b.order - a.order)
    .map(({ event }) => event);
}
