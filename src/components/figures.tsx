import { formatNaira } from "@/lib/format";

/** The three amounts that describe a position, in the order they are calculated. `received` words them for the investee. */
export function Figures({ deployed, repaid, outstanding, received }: { deployed: number; repaid: number; outstanding: number; received?: boolean }) {
  const share = deployed > 0 ? Math.min(Math.max(repaid / deployed, 0), 1) * 100 : 0;
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      <Figure label={received ? "Capital received" : "Capital deployed"} amount={deployed} />
      <Figure label="Repaid" amount={repaid} share={share} />
      <Figure label={received ? "Outstanding principal" : "Outstanding exposure"} amount={outstanding} strong />
    </dl>
  );
}

/** `share` draws how much of the capital the amount is. The figures themselves say the same, so it is decorative. */
function Figure({ label, amount, strong, share }: { label: string; amount: number; strong?: boolean; share?: number }) {
  return (
    <div className={strong ? "relative overflow-hidden rounded-2xl bg-linear-to-br from-brand to-brand-deep p-5 text-white shadow-xl shadow-brand/25" : "card p-5"}>
      {strong && <span aria-hidden className="hatch pointer-events-none absolute -top-10 -right-10 size-36 rotate-12 rounded-full text-white/20" />}
      <dt className={`text-xs font-semibold tracking-widest uppercase ${strong ? "text-white/80" : "text-muted-foreground"}`}>{label}</dt>
      <dd className="mt-2 font-display text-3xl font-bold tracking-tight tabular-nums sm:text-2xl lg:text-4xl">{formatNaira(amount)}</dd>
      {share !== undefined && (
        <span aria-hidden className="mt-3 block h-2 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full bg-linear-to-r from-brand to-brand-bright" style={{ width: `${share}%` }} />
        </span>
      )}
    </div>
  );
}
