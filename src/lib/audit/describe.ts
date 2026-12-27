import { formatChange, formatDate, formatEstimate, formatMoney, formatMonth, formatNaira, formatPercent, formatVolume } from "@/lib/format";
import type { AuditEntry } from "./data";

export type Change = { label: string; from?: string; to: string };

const TITLE: Record<string, string> = {
  "transactions.created": "Transaction created",
  "transactions.updated": "Transaction details changed",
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
  "milestones.created": "Milestone agreed",
  "milestones.completed": "Milestone completed",
  "milestones.pending": "Milestone reopened",
  "milestones.withdrawn": "Milestone withdrawn",
  "commodity_prices.updated": "Market references updated",
  "commodity_prices.update_failed": "Market reference update failed",
  "commodity_prices.rates_updated": "Exchange rates updated",
  "commodity_prices.rates_update_failed": "Exchange rate update failed",
  "commodity_prices.accepted": "Market reference accepted after review",
  "commodity_prices.rejected": "Market reference rejected after review",
  "commodity_prices.withdrawn": "Market reference withdrawn from display",
  "commodity_prices.reinstated": "Market reference reinstated",
  "organizations.created": "Organisation added",
  "organizations.updated": "Organisation profile changed",
  "profiles.created": "User account set up",
  "profiles.updated": "User account changed",
};

type Format = (value: unknown, unit: string) => string;
const words: Format = (value) => { const text = String(value); return text.length > 200 ? `${text.slice(0, 200).trimEnd()}…` : text; };
const volume: Format = (value, unit) => formatVolume(Number(value), unit).trim();
const percent: Format = (value) => formatPercent(Number(value));
const money: Format = (value) => formatNaira(Number(value));
const day: Format = (value) => formatDate(String(value));
const each: Format = (value, unit) => `${formatNaira(Number(value))} per ${unit || "unit"}`;
const reference: Format = (value) => `${formatEstimate(Number(value))} per tonne`;
const month: Format = (value) => formatMonth(String(value).slice(0, 7));

/** The columns worth reading, in the order to show them. */
const FIELDS: Record<string, [label: string, format: Format]> = {
  amount: ["Amount", money], capital_deployed: ["Capital deployed", money],
  expected_volume: ["Expected volume", volume], actual_volume: ["Verified volume", volume], reported_volume: ["Reported volume", volume],
  deviation_pct: ["Shortfall", percent], threshold_pct: ["Alert threshold", percent], deviation_threshold_pct: ["Alert threshold", percent],
  purchase_price: ["Purchase price", each], selling_price: ["Selling price", each], other_costs: ["Other costs", each], priced_on: ["Agreed on", day], price_alert_pct: ["Price alert threshold", percent],
  fall_pct: ["Price fall", percent], latest_month: ["Latest month", month], latest_price: ["Latest reference price", reference], base_month: ["Priced in", month], base_price: ["Reference price then", reference],
  reason: ["Reason", words], amendment_reason: ["Why it was amended", words], detail: ["Why", words], resolution: ["Why", words],
  summary: ["Summary", words], findings: ["Findings", words],
  title: ["Title", words], due_date: ["Due", day], completed_on: ["Completed", day],
  target_volume: ["Verified procurement", volume], target_repaid: ["Total repaid", money],
  commercial_activity: ["Activity", words], starts_on: ["Starts", day], ends_on: ["Ends", day],
  sector: ["Sector", words], location: ["Location", words], registration_number: ["Registration number", words],
  contact_name: ["Contact", words], contact_email: ["Contact email", words], name: ["Name", words], full_name: ["Name", words], role: ["Role", words],
};
/** Left out because the title says it, another field does, or it means nothing to a reader. */
const UNREMARKABLE = /^(id|status|text|unit|currency|commodity|file_name|file_type|storage_path|severity|is_verified|auto_generated|idempotency_key|report_status|org_id|type|kind|price_series|.*_(id|by|at|type))$/;

/** What a new or removed record is worth describing with. Its name is shown beside the title already. */
const FACTS: Record<string, string[]> = {
  transactions: ["capital_deployed", "expected_volume", "deviation_threshold_pct", "commercial_activity", "starts_on", "ends_on", "purchase_price", "selling_price", "other_costs", "priced_on"], monitoring_reports: ["amendment_reason", "reported_volume"],
  repayments: ["amount", "reason"], risk_alerts: ["detail"], milestones: ["due_date", "target_volume", "target_repaid"], profiles: ["role"],
  organizations: ["sector", "location"],
};

type PriceEntry = {
  source?: string; failure?: string; reason?: string; commodity?: string; month?: string; price?: number; currency?: string; unchanged?: number; rates_saved?: number;
  saved?: { commodity: string; month: string; price: number; currency?: string; previous?: number; change_pct?: number; held?: boolean; unusual?: boolean; withdrawn?: boolean }[];
  problems?: { commodity?: string; month?: string; problem: string }[];
};
/** Entries from before there was a second source were all in euros, and don't say so. */
const perTonne = (price: number, { currency = "EUR" }: { currency?: string }) => `${formatMoney(price, currency)} per tonne`;
const inMonth = (item: { commodity?: string; month?: string }) => [item.commodity, item.month && formatMonth(item.month)].filter(Boolean).join(", ");

/** Market references. The first update saves years of figures, so only the ones worth a look are listed singly. */
function describePrices({ source, failure, saved, rates_saved, unchanged, problems, reason, price, ...item }: PriceEntry): Change[] {
  if (price !== undefined) return [{ label: inMonth(item), to: perTonne(price, item) }, { label: "Reason", to: words(reason, "") }];
  const changes: Change[] = [{ label: "Source", to: words(source, "") }];
  if (rates_saved !== undefined) { if (!failure) changes.push({ label: "Monthly rates", to: `${rates_saved} saved, ${unchanged ?? 0} unchanged` }); }
  else if (saved?.length || unchanged) changes.push({ label: "Figures", to: `${saved?.length ?? 0} saved, ${unchanged ?? 0} unchanged` });
  for (const s of saved ?? []) if (s.previous !== undefined) changes.push({ label: `${inMonth(s)}, revised`, from: perTonne(s.previous, s), to: perTonne(s.price, s) });
  for (const s of saved ?? []) if (s.held) changes.push({ label: `${inMonth(s)}, held for review`, to: `${perTonne(s.price, s)}, outside the expected range` });
  for (const s of saved ?? []) if (s.unusual) changes.push({ label: `${inMonth(s)}, unusual change`, to: `${perTonne(s.price, s)}, ${formatChange(s.change_pct ?? 0)} on the previous figure` });
  for (const s of saved ?? []) if (s.withdrawn) changes.push({ label: `${inMonth(s)}, kept off display`, to: `${perTonne(s.price, s)}, the same figure as one withdrawn or rejected before` });
  for (const p of problems ?? []) changes.push(p.commodity ? { label: "Not used", to: `${inMonth(p)} ${p.problem}` } : { label: "Reason", to: p.problem });
  return changes;
}
const PRICES = ["purchase_price", "selling_price", "other_costs", "priced_on", "price_alert_pct"];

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
  // Terms are what procurement is measured against. Anything else about a transaction is one of its details.
  if (action === "transactions.updated" && Object.keys(metadata).every((column) => column === "expected_volume" || column === "deviation_threshold_pct")) title = "Monitoring terms changed";
  if (action === "transactions.updated" && Object.keys(metadata).every((column) => PRICES.includes(column))) title = was("priced_on") === null ? "Agreed prices recorded" : "Agreed prices changed";
  if (kind === "monitoring_reports" && entry.amendment) title = title.replace("Draft report", "Draft amendment").replace("Report", "Amendment");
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

  const details: Change[] = [];
  if (action === "transactions.updated") {
    const change = (column: string) => metadata[column] as { from: string; to: string } | undefined;
    for (const [column, name] of [["investee_org_id", "Investee"], ["investor_org_id", "Investor"], ["commodity", "Commodity"], ["unit", "Unit"]]) {
      const moved = change(column);
      if (moved) details.push({ label: name, from: entry.parties[moved.from] ?? moved.from, to: entry.parties[moved.to] ?? moved.to });
    }
  }

  const isChange = (value: unknown): value is { from: unknown; to: unknown } => typeof value === "object" && value !== null && "from" in value && "to" in value;
  // A closed alert's reason states every figure, and an updated one's figures say what its explanation does.
  const repeated = action === "risk_alerts.mitigated" ? (column: string) => column !== "resolution" : (column: string) => kind === "risk_alerts" && column === "detail";
  // A milestone's completion date is set by completing it and cleared by reopening it, which the title already says.
  const completed = action === "milestones.completed", reopened = action === "milestones.pending";
  const order = Object.keys(FIELDS);
  const changes = Object.entries(metadata)
    .filter((change): change is [string, { from: unknown; to: unknown }] => isChange(change[1]) && !UNREMARKABLE.test(change[0]) && !repeated(change[0]) && !reopened)
    .sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map(([column, { from, to }]) => (column === "resolution" || completed ? { label: label(column), to: show(column, to) } : { label: label(column), from: show(column, from), to: show(column, to) }));
  return { title, changes: [...details, ...changes] };
}
