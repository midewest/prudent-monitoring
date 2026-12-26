import type { Procurement } from "@/lib/calculations";
import { formatPercent } from "@/lib/format";

/** Procurement against target, in words with an icon, so it never relies on colour. */
export function ProcurementStatus({ procurement }: { procurement: Procurement }) {
  if (procurement.status === "no-target") return <span className="text-muted-foreground">No target set</span>;
  if (procurement.status === "unverified") return <span className="text-muted-foreground">Not yet verified</span>;

  const { status, shortfallPct } = procurement;
  const words =
    shortfallPct > 0 ? `${formatPercent(shortfallPct)} shortfall`
    : shortfallPct < 0 ? `${formatPercent(-shortfallPct)} above target`
    : "On target";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${status === "breach" ? "bg-destructive/12" : "bg-good/12"}`}>
      <svg viewBox="0 0 12 12" aria-hidden className={`size-3 shrink-0 ${status === "breach" ? "text-destructive" : "text-good"}`}>
        {status === "breach"
          ? <path fill="currentColor" d="M6 .8 11.8 11H.2z" />
          : <path fill="none" stroke="currentColor" strokeWidth="2" d="m1.5 6.5 3 3 6-7" />}
      </svg>
      {words}
      {status === "within" && shortfallPct > 0 && <span className="font-normal text-muted-foreground">within threshold</span>}
    </span>
  );
}
