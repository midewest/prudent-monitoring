type Measured = { filled: number; mark: number; breach: boolean };

/** Where a figure stands between nothing and what was expected. The mark is the alert line. Decorative: words beside it say the same. */
export const Bar = ({ filled, mark, breach, className }: Measured & { className: string }) => (
  <span className={`relative block ${className}`}>
    <span className={`absolute inset-0 overflow-hidden rounded-full ${breach ? "bg-destructive/30" : "bg-track"}`}>
      <span className="absolute inset-y-0 left-0 border-r-2 border-card bg-primary last:rounded-l-full" style={{ width: `${filled}%` }} />
    </span>
    <span className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground ring-2 ring-card" style={{ left: `calc(${mark}% - 1px)` }} />
  </span>
);

/** The same at full size, with its three figures written where they fall. */
export const Scale = ({ alertBelow, now, full, dim, ...measured }: Measured & { alertBelow: string; now: string; full: string; dim?: boolean }) => (
  <div aria-hidden className="text-xs text-muted-foreground tabular-nums">
    <p className="pb-2.5 text-right" style={{ width: `max(${measured.mark}%, 9rem)` }}>Alert below {alertBelow}</p>
    <Bar {...measured} className="h-3.5" />
    <p className="flex justify-between gap-4 pt-2.5">
      <span className={dim ? "" : "font-medium text-foreground"}>{now}</span>
      <span className="text-right">{full}</span>
    </p>
  </div>
);

/** How much of `of` there is, and whether it is short by more than the threshold. */
export const measure = (part: number, of: number, thresholdPct: number): Measured => ({
  filled: Math.min(Math.max(part / of, 0), 1) * 100,
  mark: Math.min(Math.max(100 - thresholdPct, 0), 100),
  breach: ((of - part) / of) * 100 > thresholdPct,
});
