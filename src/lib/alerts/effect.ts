import type { Procurement } from "@/lib/calculations";
import { formatPercent } from "@/lib/format";

/** What a change will do to a transaction's risk alert, to say so before it is confirmed. Null if nothing. */
export function alertEffect(before: Procurement, after: Procurement): string | null {
  if (after.status === "breach") {
    const outcome = before.status === "breach" ? "the open risk alert will be updated" : "a risk alert will be raised";
    return `Verified procurement will be ${formatPercent(after.shortfallPct)} short, which is above the threshold, so ${outcome}.`;
  }
  return before.status === "breach" && after.status === "within" ? "The shortfall will no longer be above the threshold, so the open risk alert will close." : null;
}
