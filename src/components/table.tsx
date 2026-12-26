import type { ReactNode } from "react";

/** A table that scrolls sideways on narrow screens instead of squeezing the amounts. */
export function Table({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="mt-3 overflow-x-auto outline-offset-2 focus-visible:outline-2">
      <table className="w-full text-left text-sm">{children}</table>
    </div>
  );
}

const cell = (amount?: boolean) => `py-3 pr-6 last:pr-0 whitespace-nowrap ${amount ? "text-right tabular-nums" : ""}`;

export const Th = ({ amount, children }: { amount?: boolean; children: ReactNode }) => (
  <th scope="col" className={`${cell(amount)} border-b border-border font-medium text-muted-foreground`}>{children}</th>
);
export const Td = ({ amount, children }: { amount?: boolean; children: ReactNode }) => (
  <td className={`${cell(amount)} border-b border-border align-top`}>{children}</td>
);
