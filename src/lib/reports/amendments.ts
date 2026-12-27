import type { ListedReport } from "./data";

type Listed = Pick<ListedReport, "id" | "amendsId" | "publishedAt">;

/** The report this one corrects, and the one that corrects it, among those the viewer may see. */
export const amendmentsOf = <T extends Listed>(report: Pick<Listed, "id" | "amendsId">, reports: T[]) => ({
  corrects: reports.find((other) => other.id === report.amendsId) ?? null,
  correctedBy: reports.find((other) => other.amendsId === report.id) ?? null,
});

/** When a measurement was first published, however often it has been corrected since. Mirrors private.first_published() in the database. */
function firstPublished(id: string | null, reports: Listed[]): string | null {
  let report = reports.find((other) => other.id === id);
  while (report?.amendsId) report = reports.find((other) => other.id === report?.amendsId);
  return report?.publishedAt ?? null;
}

/** Whether publishing this report would set the transaction's verified volume. Correcting an old report must not undo a newer measurement. */
export function setsVolume(report: { amendsId: string | null; reportedVolume: number | null }, reports: Listed[], verifiedReportId: string | null) {
  if (report.reportedVolume === null) return false;
  const current = firstPublished(verifiedReportId, reports), corrected = firstPublished(report.amendsId, reports);
  return !(current && corrected && Date.parse(current) > Date.parse(corrected));
}
