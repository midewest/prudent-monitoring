import { Bar, measure, Scale } from "@/components/scale";
import { formatVolume } from "@/lib/format";

type Volumes = { expected: number | null; verified: number | null; thresholdPct: number };

/** Verified volume against expected, small, for beside the words that say the same. The mark is the alert line. */
export function ProcurementGauge({ className = "", expected, verified, thresholdPct }: Volumes & { className?: string }) {
  if (verified === null || expected === null || !(expected > 0)) return null;
  return <span aria-hidden className={`block ${className}`}><Bar {...measure(verified, expected, thresholdPct)} className="h-1.5" /></span>;
}

/** The same scale at full size, with its three volumes written where they fall. The page gives them in words too. */
export function ProcurementScale({ unit, expected, verified, thresholdPct }: Volumes & { unit: string }) {
  if (expected === null || !(expected > 0)) return null;
  return (
    <Scale
      {...measure(verified ?? 0, expected, thresholdPct)} breach={verified !== null && measure(verified, expected, thresholdPct).breach} dim={verified === null}
      alertBelow={formatVolume(expected * (1 - thresholdPct / 100), unit)}
      now={verified === null ? "Nothing verified yet" : `${formatVolume(verified, unit)} verified`} full={`${formatVolume(expected, unit)} expected`}
    />
  );
}
