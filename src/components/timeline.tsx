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

/** What happened and when, newest first. */
export const Timeline = ({ items }: { items: TimelineItem[] }) => (
  <ol className="card mt-3 px-5 text-sm">
    {items.map((item) => (
      <li key={item.id} className="grid gap-x-8 gap-y-1 border-b py-3 last:border-b-0 sm:grid-cols-[13rem_1fr]">
        <p className="text-muted-foreground">
          <time dateTime={item.at}>{formatDateTime(item.at)}</time>
          {item.by && <span className="block">{item.by}</span>}
        </p>
        <div className="min-w-0 break-words">
          <p className="font-medium">{item.title}</p>
          {item.record && <p>{item.record}</p>}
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
      </li>
    ))}
  </ol>
);
