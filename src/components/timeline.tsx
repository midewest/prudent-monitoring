import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/format";

export type TimelineItem = {
  id: string; at: string; title: string;
  /** Who did it, when that is known and worth saying. */
  by?: string;
  /** The record it happened to. */
  record?: ReactNode;
  changes?: { label: string; from?: string; to: string }[];
};

/** What happened and when, newest first, down a line. */
export const Timeline = ({ items }: { items: TimelineItem[] }) => (
  <ol className="@container text-sm">
    {items.map((item) => (
      <li key={item.id} className="group relative grid gap-x-8 gap-y-0.5 pb-6 pl-7 last:pb-0 @xl:grid-cols-[minmax(0,1fr)_auto]">
        <span aria-hidden className="absolute top-3 bottom-0 left-[0.3125rem] w-px translate-y-1.5 bg-border group-last:hidden" />
        <span aria-hidden className="absolute top-[0.4rem] left-0 size-[0.6875rem] rounded-full border-2 border-primary bg-card" />
        <div className="min-w-0 break-words">
          <p className="font-medium">{item.title}</p>
          {item.record && <div>{item.record}</div>}
          {item.changes && item.changes.length > 0 && (
            <dl className="mt-1 text-muted-foreground">
              {item.changes.map(({ label, from, to }) => (
                <div key={`${label} ${to}`}>
                  <dt className="inline">{label}: </dt>
                  <dd className="inline whitespace-pre-line text-foreground">{from === undefined ? to : `${from} changed to ${to}`}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <p className="text-xs text-muted-foreground @xl:pt-0.5 @xl:text-right">
          <time dateTime={item.at}>{formatDateTime(item.at)}</time>
          {item.by && <span className="block">{item.by}</span>}
        </p>
      </li>
    ))}
  </ol>
);
