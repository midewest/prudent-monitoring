import { formatNaira } from "@/lib/format";

/** The three amounts that describe a position, in the order they are calculated. `received` words them for the investee. */
export function Figures({ deployed, repaid, outstanding, received }: { deployed: number; repaid: number; outstanding: number; received?: boolean }) {
  return (
    <dl className="grid gap-x-8 gap-y-5 border-y border-border py-6 sm:grid-cols-3">
      <Figure label={received ? "Capital received" : "Capital deployed"} amount={deployed} />
      <Figure label="Repaid" amount={repaid} />
      <Figure label={received ? "Outstanding principal" : "Outstanding exposure"} amount={outstanding} strong />
    </dl>
  );
}

function Figure({ label, amount, strong }: { label: string; amount: number; strong?: boolean }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={`mt-1 text-2xl tracking-tight ${strong ? "font-semibold" : ""}`}>{formatNaira(amount)}</dd>
    </div>
  );
}
