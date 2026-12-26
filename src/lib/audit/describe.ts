import { formatChange, formatMoney, formatMonth, formatNaira, formatPercent, formatVolume } from "@/lib/format";
import type { AuditEntry } from "./data";

export type Change = { label: string; from?: string; to: string };

const TITLE: Record<string, string> = {
  "transactions.created": "Transaction created",
  "transactions.updated": "Monitoring terms changed",
  "monitoring_reports.created": "Report drafted",
  "monitoring_reports.updated": "Draft report edited",
  "monitoring_reports.verified": "Report verified",
  "monitoring_reports.draft": "Report returned to draft",
  "monitoring_reports.published": "Report published",
  "monitoring_reports.deleted": "Draft report deleted",
  "evidence_files.created": "Evidence added",
  "evidence_files.deleted": "Evidence removed",
  "evidence_files.opened": "Evidence opened",
  "evidence_files.refused": "Evidence access refused",
  "evidence_files.cleaned_up": "Files from failed uploads cleared",
  "repayments.created": "Repayment recorded",
  "repayments.reversed": "Repayment reversed",
  "risk_alerts.created": "Risk alert raised",
  "risk_alerts.updated": "Open risk alert updated",
  "risk_alerts.mitigated": "Risk alert closed",
  "recommendations.created": "Recommendation added",
  "recommendations.in_progress": "Recommendation started",
  "recommendations.done": "Recommendation marked as done",
  "recommendations.withdrawn": "Recommendation withdrawn",
  "commodity_prices.updated": "Market references updated",
  "commodity_prices.update_failed": "Market reference update failed",
  "commodity_prices.accepted": "Market reference accepted after review",
  "commodity_prices.rejected": "Market reference rejected after review",
  "commodity_prices.withdrawn": "Market reference withdrawn from display",
  "commodity_prices.reinstated": "Market reference reinstated",
  "organizations.created": "Organisation added",
  "organizations.updated": "Organisation renamed",
  "profiles.created": "User account set up",
  "profiles.updated": "User account changed",
};

type Format = (value: unknown, unit: string) => string;
const words: Format = (value) => { const text = String(value); return text.length > 200 ? `${text.slice(0, 200).trimEnd()}…` : text; };
const volume: Format = (value, unit) => formatVolume(Number(value), unit).trim();
const percent: Format = (value) => formatPercent(Number(value));
const money: Format = (value) => formatNaira(Number(value));

/** The columns worth reading, in the order to show them. */
const FIELDS: Record<string, [label: string, format: Format]> = {
  amount: ["Amount", money], capital_deployed: ["Capital deployed", money],
  expected_volume: ["Expected volume", volume], actual_volume: ["Verified volume", volume], reported_volume: ["Reported volume", volume],
  deviation_pct: ["Shortfall", percent], threshold_pct: ["Alert threshold", percent], deviation_threshold_pct: ["Alert threshold", percent],
  reason: ["Reason", words], detail: ["Why", words], resolution: ["Why", words],
  summary: ["Summary", words], findings: ["Findings", words],
  title: ["Title", words], due_date: ["Due", words], name: ["Name", words], full_name: ["Name", words], role: ["Role", words],
};
/** Left out because the title says it, another field does, or it means nothing to a reader. */
const UNREMARKABLE = /^(id|status|text|unit|currency|commodity|file_name|file_type|storage_path|severity|is_verified|auto_generated|idempotency_key|report_status|org_id|type|.*_(id|by|at|type))$/;

/** What a new or removed record is worth describing with. Its name is shown beside the title already. */
const FACTS: Record<string, string[]> = {
  transactions: ["capital_deployed", "expected_volume", "deviation_threshold_pct"], monitoring_reports: ["reported_volume"],
  repayments: ["amount", "reason"], risk_alerts: ["detail"], milestones: ["due_date"], profiles: ["role"],
};

type PriceEntry = {
  source?: string; reason?: string; commodity?: string; month?: string; price?: number; unchanged?: number;
  saved?: { commodity: string; month: string; price: number; previous?: number; change_pct?: number; held?: boolean; unusual?: boolean; withdrawn?: boolean }[];
  problems?: { commodity?: string; month?: string; problem: string }[];
};
const euros = (price: number) => `${formatMoney(price, "EUR")} per tonne`;
const inMonth = (item: { commodity?: string; month?: string }) => [item.commodity, item.month && formatMonth(item.month)].filter(Boolean).join(", ");

/** Market references. The first update saves years of figures, so only the ones worth a look are listed singly. */
function describePrices({ source, saved, unchanged, problems, reason, price, ...item }: PriceEntry): Change[] {
  if (price !== undefined) return [{ label: inMonth(item), to: euros(price) }, { label: "Reason", to: words(reason, "") }];
  const changes: Change[] = [{ label: "Source", to: words(source, "") }];
  if (saved?.length || unchanged) changes.push({ label: "Figures", to: `${saved?.length ?? 0} saved, ${unchanged ?? 0} unchanged` });
  for (const s of saved ?? []) if (s.previous !== undefined) changes.push({ label: `${inMonth(s)}, revised`, from: euros(s.previous), to: euros(s.price) });
  for (const s of saved ?? []) if (s.held) changes.push({ label: `${inMonth(s)}, held for review`, to: `${euros(s.price)}, outside the expected range` });
  for (const s of saved ?? []) if (s.unusual) changes.push({ label: `${inMonth(s)}, unusual change`, to: `${euros(s.price)}, ${formatChange(s.change_pct ?? 0)} on the previous figure` });
  for (const s of saved ?? []) if (s.withdrawn) changes.push({ label: `${inMonth(s)}, kept off display`, to: `${euros(s.price)}, the same figure as one withdrawn or rejected before` });
  for (const p of problems ?? []) changes.push(p.commodity ? { label: "Not used", to: `${inMonth(p)} ${p.problem}` } : { label: "Reason", to: p.problem });
  return changes;
}
/** An audit entry in words: what happened, and what it changed. */
export function describe(entry: AuditEntry): { title: string; changes: Change[] } {
  const { action, metadata } = entry;
  const [kind] = action.split(".");
  const unit = entry.transaction?.unit ?? "";
  const show = (column: string, value: unknown) => (value === null || value === undefined ? "None" : (FIELDS[column]?.[1] ?? words)(value, unit));
  const label = (column: string) => FIELDS[column]?.[0] ?? `${column[0].toUpperCase()}${column.slice(1).replaceAll("_", " ")}`;
  const was = (column: string) => (metadata[column] as { from?: unknown } | undefined)?.from;

  let title = TITLE[action] ?? action.replace(/[._]/g, " ");
  if (action === "transactions.updated" && "verified_report_id" in metadata) title = "Verified volume updated";
  if (action === "recommendations.in_progress" && was("status") === "done") title = "Recommendation reopened";

  if (kind === "commodity_prices") return { title, changes: describePrices(metadata as PriceEntry) };
  if (action === "evidence_files.cleaned_up") {
    return { title, changes: [{ label: "Files", to: String((metadata.files as unknown[] | undefined)?.length ?? 0) }] };
  }
  if (action === "evidence_files.refused") {
    return { title, changes: [{ label: "Report at the time", to: words(metadata.report_status, unit) }] };
  }
  if ("id" in metadata) { // the whole record, as it was created, reversed or deleted
    const facts = (FACTS[kind] ?? []).filter((column) => metadata[column] !== null && metadata[column] !== undefined);
    return { title, changes: facts.map((column) => ({ label: label(column), to: show(column, metadata[column]) })) };
  }

  const isChange = (value: unknown): value is { from: unknown; to: unknown } => typeof value === "object" && value !== null && "from" in value && "to" in value;
  // A closed alert's reason states every figure, and an updated one's figures say what its explanation does.
  const repeated = action === "risk_alerts.mitigated" ? (column: string) => column !== "resolution" : (column: string) => kind === "risk_alerts" && column === "detail";
  const order = Object.keys(FIELDS);
  const changes = Object.entries(metadata)
    .filter((change): change is [string, { from: unknown; to: unknown }] => isChange(change[1]) && !UNREMARKABLE.test(change[0]) && !repeated(change[0]))
    .sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map(([column, { from, to }]) => (column === "resolution" ? { label: label(column), to: show(column, to) } : { label: label(column), from: show(column, from), to: show(column, to) }));
  return { title, changes };
}
