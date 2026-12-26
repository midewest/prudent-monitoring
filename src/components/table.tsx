import type { ReactNode } from "react";

/** A table that scrolls sideways on narrow screens instead of squeezing the amounts. */
export function Table({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="card mt-3 overflow-x-auto outline-offset-2 focus-visible:outline-2">
      <table className="w-full text-left text-sm [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-accent/50 [&_tbody_tr:last-child_td]:border-b-0">{children}</table>
    </div>
  );
}

const cell = (amount?: boolean) => `px-4 whitespace-nowrap first:pl-5 last:pr-5 ${amount ? "text-right tabular-nums" : ""}`;

export const Th = ({ amount, children }: { amount?: boolean; children: ReactNode }) => (
  <th scope="col" className={`${cell(amount)} border-b border-border bg-accent py-2.5 text-xs font-semibold tracking-wider text-accent-foreground uppercase`}>{children}</th>
);
export const Td = ({ amount, children }: { amount?: boolean; children: ReactNode }) => (
  <td className={`${cell(amount)} border-b border-border py-3.5 align-top`}>{children}</td>
);
