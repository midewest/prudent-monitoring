import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * A titled part of a page. Everything a page says sits in one, so the title, its note and its actions are
 * always in the same place. `flush` lets a table or list run to the edges.
 */
export function Panel({ title, note, action, flush, className, children }: {
  title: ReactNode; note?: ReactNode; action?: ReactNode; flush?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <section className={cn("panel min-w-0 overflow-hidden", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {note && <p className="mt-1 max-w-[68ch] text-sm text-muted-foreground">{note}</p>}
        </div>
        {action}
      </div>
      <div className={flush ? "mt-4 border-t" : "px-5 pt-4 pb-5 sm:px-6 sm:pb-6"}>{children}</div>
    </section>
  );
}

/** What a panel says when it has nothing to show. */
export const Quiet = ({ className, children }: { className?: string; children: ReactNode }) => (
  <p className={cn("max-w-[68ch] text-sm text-muted-foreground", className)}>{children}</p>
);

/**
 * The working area beside a narrower column of reference material, which follows it on smaller screens. `tables`
 * keeps the working area full width for longer, so its amounts aren't cut off.
 */
export const Columns = ({ main, side, tables }: { main: ReactNode; side: ReactNode; tables?: boolean }) => (
  <div className={`mt-6 grid items-start gap-6 ${tables ? "min-[90rem]:grid-cols-[minmax(0,1fr)_21rem]" : "xl:grid-cols-[minmax(0,1fr)_21rem]"}`}>
    <div className="grid min-w-0 gap-6">{main}</div>
    <div className={`grid min-w-0 items-start gap-6 md:grid-cols-2 ${tables ? "min-[90rem]:grid-cols-1" : "xl:grid-cols-1"}`}>{side}</div>
  </div>
);
