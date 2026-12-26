import { AlertIcon, CheckIcon } from "@/components/icons";
import type { Procurement } from "@/lib/calculations";
import { formatPercent } from "@/lib/format";

/** Procurement against target, in words with an icon, so it never relies on colour. */
export function ProcurementStatus({ procurement }: { procurement: Procurement }) {
  if (procurement.status === "no-target") return <span className="text-muted-foreground">No target set</span>;
  if (procurement.status === "unverified") return <span className="text-muted-foreground">Not yet verified</span>;

  const { status, shortfallPct } = procurement;
  const breach = status === "breach";
  const words =
    shortfallPct > 0 ? `${formatPercent(shortfallPct)} shortfall`
    : shortfallPct < 0 ? `${formatPercent(-shortfallPct)} above target`
    : "On target";
  const Icon = breach ? AlertIcon : CheckIcon;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-2 text-xs !font-medium whitespace-nowrap ${breach ? "bg-destructive-soft text-destructive" : "bg-good-soft text-good"}`}>
      <Icon className="size-3.5 stroke-2" />
      {words}
      {status === "within" && shortfallPct > 0 && <span>within threshold</span>}
    </span>
  );
}
