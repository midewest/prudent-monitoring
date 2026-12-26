import { formatVolume } from "@/lib/format";

type Volumes = { expected: number | null; verified: number | null; thresholdPct: number };

function measure({ expected, verified, thresholdPct }: Volumes) {
  if (expected === null || !(expected > 0)) return null;
  return {
    filled: Math.min(Math.max((verified ?? 0) / expected, 0), 1) * 100,
    mark: Math.min(Math.max(100 - thresholdPct, 0), 100),
    breach: verified !== null && ((expected - verified) / expected) * 100 > thresholdPct,
  };
}

const Bar = ({ filled, mark, breach, className }: { filled: number; mark: number; breach: boolean; className: string }) => (
  <span className={`relative block ${className}`}>
    <span className={`absolute inset-0 overflow-hidden rounded-full ${breach ? "bg-destructive/30" : "bg-track"}`}>
      <span className="absolute inset-y-0 left-0 border-r-2 border-card bg-primary last:rounded-l-full" style={{ width: `${filled}%` }} />
    </span>
    <span className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground ring-2 ring-card" style={{ left: `calc(${mark}% - 1px)` }} />
  </span>
);

/** Verified volume against expected, small, for beside the words that say the same. The mark is the alert line. */
export function ProcurementGauge({ className = "", ...volumes }: Volumes & { className?: string }) {
  const measured = volumes.verified !== null && measure(volumes);
  return measured && <span aria-hidden className={`block ${className}`}><Bar {...measured} className="h-1.5" /></span>;
}

/** The same scale at full size, with its three volumes written where they fall. The page gives them in words too. */
export function ProcurementScale({ unit, ...volumes }: Volumes & { unit: string }) {
  const measured = measure(volumes);
  if (!measured || volumes.expected === null) return null;
  const { expected, verified, thresholdPct } = volumes;
  return (
    <div aria-hidden className="text-xs text-muted-foreground tabular-nums">
      <p className="pb-2.5 text-right" style={{ width: `max(${measured.mark}%, 9rem)` }}>Alert below {formatVolume(expected * (1 - thresholdPct / 100), unit)}</p>
      <Bar {...measured} className="h-3.5" />
      <p className="flex justify-between pt-2.5">
        <span className={verified === null ? "" : "font-medium text-foreground"}>{verified === null ? "Nothing verified yet" : `${formatVolume(verified, unit)} verified`}</span>
        <span>{formatVolume(expected, unit)} expected</span>
      </p>
    </div>
  );
}
