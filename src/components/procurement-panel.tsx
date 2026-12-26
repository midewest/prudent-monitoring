import type { ReactNode } from "react";
import { Panel } from "@/components/panel";
import { ProcurementScale } from "@/components/procurement-gauge";
import { ProcurementStatus } from "@/components/procurement-status";
import { formatPercent, formatVolume } from "@/lib/format";
import type { Transaction } from "@/lib/transactions/data";

/** A transaction's goods, measured against what was expected. Beside its money, because the two move separately. */
export function ProcurementPanel({ transaction, terms }: { transaction: Transaction; terms?: ReactNode }) {
  const { expectedVolume, verifiedVolume, thresholdPct, unit } = transaction;
  return (
    <Panel title="Procurement" action={<ProcurementStatus procurement={transaction.procurement} />} className="flex flex-col [&>:last-child]:flex [&>:last-child]:flex-1 [&>:last-child]:flex-col [&>:last-child]:justify-between [&>:last-child]:gap-7">
      <ProcurementScale expected={expectedVolume} verified={verifiedVolume} thresholdPct={thresholdPct} unit={unit} />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-4 text-sm sm:grid-cols-3">
        <div><dt className="text-muted-foreground">Expected volume</dt><dd className="mt-0.5 font-medium">{expectedVolume === null ? "Not set" : formatVolume(expectedVolume, unit)}</dd></div>
        <div><dt className="text-muted-foreground">Verified volume</dt><dd className="mt-0.5 font-medium">{verifiedVolume === null ? "No published report yet" : formatVolume(verifiedVolume, unit)}</dd></div>
        <div><dt className="text-muted-foreground">Alert threshold</dt><dd className="mt-0.5 font-medium">Shortfall above {formatPercent(thresholdPct)}{terms}</dd></div>
      </dl>
    </Panel>
  );
}
