/** A check mark inside a seal: something has been looked at. Decorative, as the name sits beside it. */
export function LogoMark({ className = "size-8", inverse }: { className?: string; inverse?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <rect width="32" height="32" rx="8" fill={inverse ? "#fff" : "var(--brand)"} />
      <path d="m9 16.6 4.7 4.7L23.4 11.6" fill="none" stroke={inverse ? "var(--brand)" : "#fff"} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
