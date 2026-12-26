import { formatMoney, formatMonth } from "@/lib/format";

type Point = { month: string; price: number; currency: string };
const short = (month: string) => { const [name, year] = formatMonth(month).split(" "); return `${name.slice(0, 3)} ${year}`; };

/**
 * Recent months as a line, oldest first. The scale runs from the lowest to the highest of them, both written on
 * it, so it shows movement and not size. Pointing at a month gives its figure. The table of months has them all.
 */
export function PriceTrend({ points }: { points: Point[] }) {
  if (points.length < 2) return null;
  const prices = points.map((p) => p.price);
  const low = Math.min(...prices), high = Math.max(...prices), range = high - low || 1;
  const spots = points.map((p, i) => ({ ...p, x: (i / (points.length - 1)) * 100, y: 100 - ((p.price - low) / range) * 100 }));
  const line = spots.map(({ x, y }, i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  const last = spots[spots.length - 1];
  return (
    <div aria-hidden className="mt-5 text-xs text-muted-foreground tabular-nums">
      <p>High {formatMoney(high, last.currency)}</p>
      <div className="relative my-2 h-28 border-y">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <path d={`${line}V100H0Z`} fill="var(--primary)" opacity="0.09" />
          <path d={line} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="absolute size-2.5 -translate-1/2 rounded-full bg-primary ring-2 ring-card" style={{ left: "100%", top: `${last.y}%` }} />
        {spots.map(({ month, price, currency, x, y }, i) => (
          <span key={month} className="group absolute inset-y-0 -translate-x-1/2" style={{ left: `${x}%`, width: `${100 / (spots.length - 1)}%` }}>
            <span className="absolute inset-y-0 left-1/2 w-px bg-foreground/40 opacity-0 group-hover:opacity-100" />
            <span className="absolute left-1/2 size-2.5 -translate-1/2 rounded-full bg-primary opacity-0 ring-2 ring-card group-hover:opacity-100" style={{ top: `${y}%` }} />
            <span className={`pointer-events-none absolute bottom-full z-10 mb-1 rounded-lg bg-ink px-3 py-2 whitespace-nowrap text-white opacity-0 shadow-lg group-hover:opacity-100 ${i < spots.length / 2 ? "left-1/2" : "right-1/2"}`}>
              <span className="block text-white/75">{short(month)}</span><span className="block text-sm font-semibold">{formatMoney(price, currency)}</span>
            </span>
          </span>
        ))}
      </div>
      <div className="flex justify-between gap-3"><span>Low {formatMoney(low, last.currency)}</span><span>{short(points[0].month)} to {short(last.month)}</span></div>
    </div>
  );
}
