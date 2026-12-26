/**
 * Verified volume against expected: the filled part was verified, the hatched part is missing, and the
 * mark is as low as it may fall before an alert. Decorative: the words beside it say the same.
 */
export function ProcurementGauge({ expected, verified, thresholdPct, className = "" }: {
  expected: number | null; verified: number | null; thresholdPct: number; className?: string;
}) {
  if (expected === null || verified === null || !(expected > 0)) return null;
  const filled = Math.min(Math.max(verified / expected, 0), 1) * 100;
  const breach = ((expected - verified) / expected) * 100 > thresholdPct;
  const mark = Math.min(Math.max(100 - thresholdPct, 0), 100);
  return (
    <span aria-hidden className={`relative block h-2.5 ${className}`}>
      <span className={`absolute inset-0 overflow-hidden rounded-full ${breach ? "bg-destructive/10" : "bg-muted"}`}>
        {breach && <span className="hatch absolute inset-0 text-destructive/60" />}
        <span className="absolute inset-y-0 left-0 bg-linear-to-r from-brand to-brand-bright" style={{ width: `${filled}%` }} />
      </span>
      <span className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground" style={{ left: `calc(${mark}% - 1px)` }} />
    </span>
  );
}
