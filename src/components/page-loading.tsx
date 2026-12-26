const Block = ({ className }: { className: string }) => <span className={`block rounded-xl bg-foreground/7 motion-safe:animate-pulse ${className}`} />;

/** The outline of a page while it loads. `small` is for inside a panel. */
export function PageLoading({ small }: { small?: boolean }) {
  return (
    <div role="status">
      <span className="sr-only">Loading…</span>
      {small
        ? <span aria-hidden className="mt-6 grid gap-5"><Block className="h-4 w-2/3" /><Block className="h-11" /><Block className="h-11" /><Block className="h-11" /></span>
        : (
          <span aria-hidden className="grid gap-6">
            <Block className="h-9 w-72 max-w-full" />
            <Block className="h-52" />
            <span className="grid gap-6 lg:grid-cols-3"><Block className="h-64 lg:col-span-2" /><Block className="h-64" /></span>
          </span>
        )}
    </div>
  );
}
