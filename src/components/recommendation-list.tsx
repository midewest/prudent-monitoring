import type { ReactNode } from "react";
import { TextLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
import type { Recommendation } from "@/lib/recommendations/data";
import { STATUS_LABEL } from "@/lib/recommendations/status";

const VARIANT = { open: "warn", in_progress: "accent", done: "good", withdrawn: "neutral" } as const;
/** Only Prudent staff can read each other's names. Everyone else is told it was Prudent. */
const signed = ({ by, at }: { by: string | null; at: string }) => `${by ?? "Prudent"}, ${formatDate(at)}`;

/** Recommendations with their status. `reports` is where to link their reports, on pages that aren't the report itself. */
export function RecommendationList({ items, reports, steps }: {
  items: Recommendation[]; reports?: `/${string}/reports`;
  /** Adds the ways to move one on, which only Prudent has. `textId` is the element holding its words. */
  steps?: (item: Recommendation, textId: string) => ReactNode;
}) {
  return (
    <ul className="-my-4 text-sm">
      {items.map((item) => (
        <li key={item.id} className="border-b py-4 last:border-b-0">
          <div className="flex items-start justify-between gap-6">
            <p id={`recommendation-${item.id}`} className="max-w-[68ch] min-w-0 font-medium whitespace-pre-line break-words">{item.text}</p>
            <Badge variant={VARIANT[item.status]}>{STATUS_LABEL[item.status]}</Badge>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {reports && <>From <TextLink href={`${reports}/${item.report.id}`}>{item.report.summary || "a report with no summary"}</TextLink><br /></>}
            Added by {signed(item.added)}{item.moved && `. ${STATUS_LABEL[item.status]}: ${signed(item.moved)}`}
          </p>
          {steps?.(item, `recommendation-${item.id}`)}
        </li>
      ))}
    </ul>
  );
}
