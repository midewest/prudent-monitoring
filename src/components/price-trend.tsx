/**
 * Recent months as bars measured from zero, oldest first, the latest one picked out.
 * Decorative: the table of months gives every number.
 */
export function PriceTrend({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const top = Math.max(...values);
  return (
    <span aria-hidden className="mt-4 flex h-16 items-end gap-1">
      {values.map((value, i) => (
        <span
          key={i} style={{ height: `${(value / top) * 100}%` }}
          className={`min-w-0 flex-1 rounded-t-sm ${i === values.length - 1 ? "bg-linear-to-t from-brand to-brand-bright" : "bg-brand/25"}`}
        />
      ))}
    </span>
  );
}
