import type { ReactNode } from "react";
import { TextLink } from "@/components/text-link";
import { formatDate } from "@/lib/format";
import type { ListedReport } from "@/lib/reports/data";

type Reports = `/${string}/reports`;
const Notice = ({ warn, children }: { warn?: boolean; children: ReactNode }) => (
  <div className={`mt-6 rounded-xl p-4 text-sm sm:px-6 ${warn ? "bg-warn-soft" : "bg-accent"}`}>{children}</div>
);

/** Ties a corrected report to its correction, on both, so neither can be read without knowing about the other. */
export function AmendmentNotice({ corrects, correctedBy, reason, reports }: {
  corrects: ListedReport | null; correctedBy: ListedReport | null; reason: string | null; reports: Reports;
}) {
  return (
    <>
      {correctedBy && (
        <Notice warn>
          {correctedBy.publishedAt
            ? <><strong className="font-semibold">This report has been amended.</strong> A correction was published on {formatDate(correctedBy.publishedAt)}. <TextLink href={`${reports}/${correctedBy.id}`}>Read the amendment</TextLink></>
            : <><strong className="font-semibold">An amendment to this report is being prepared.</strong> Only Prudent can see it until it is published. <TextLink href={`${reports}/${correctedBy.id}`}>Open the amendment</TextLink></>}
          {correctedBy.publishedAt && <span className="mt-1 block">Why: {correctedBy.amendmentReason}</span>}
        </Notice>
      )}
      {corrects && (
        <Notice>
          <strong className="font-semibold">Amendment.</strong> This corrects the report published on {formatDate(corrects.publishedAt ?? "")}. <TextLink href={`${reports}/${corrects.id}`}>Read the original</TextLink>
          <span className="mt-1 block whitespace-pre-line">Why: {reason}</span>
        </Notice>
      )}
    </>
  );
}

/** The same in a few words, for a row in a list. */
export const amendmentLabel = (report: ListedReport, reports: ListedReport[]) =>
  [report.amendsId && "Amendment", reports.some((other) => other.amendsId === report.id && other.publishedAt) && "Amended since"].filter(Boolean).join(", ");
