import type { ReactNode } from "react";

/**
 * A table for the inside of a flush panel. It scrolls sideways when the amounts don't fit, and on a small screen
 * each row becomes a block. Roles are written out because browsers drop them when rows stop being laid out as rows.
 */
export function Table({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto -outline-offset-2 focus-visible:outline-2">
      <table role="table" className="stack-table w-full text-left text-sm min-[56rem]:[&_tbody_tr:hover]:bg-muted min-[56rem]:[&_tbody_tr:last-child_td]:border-b-0">{children}</table>
    </div>
  );
}

const cell = (amount?: boolean) => `px-3 first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6 whitespace-nowrap ${amount ? "text-right tabular-nums" : ""}`;

export const Tr = ({ children }: { children: ReactNode }) => <tr role="row" className="transition-colors">{children}</tr>;
export const Th = ({ amount, children }: { amount?: boolean; children: ReactNode }) => (
  <th role="columnheader" scope="col" className={`${cell(amount)} border-b bg-muted py-2.5 text-xs font-medium text-muted-foreground`}>{children}</th>
);
/**
 * `label` repeats the column's heading, for when a small screen shows the row as a block. `fill` takes the width
 * the other columns leave, so a long title is shortened before an amount is cut off.
 */
export const Td = ({ amount, label, fill, children }: { amount?: boolean; label?: string; fill?: boolean; children: ReactNode }) => (
  <td role="cell" data-label={label} className={`${cell(amount)} border-b py-3.5 align-top ${fill ? "w-full max-w-0" : ""}`}>{children}</td>
);
