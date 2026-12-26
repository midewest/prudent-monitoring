"use client";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-16">
      <h1 className="text-2xl font-semibold">We couldn&apos;t load this page</h1>
      <p className="mt-2 mb-6 text-sm opacity-70">
        This is usually a brief connection problem.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="self-start rounded-md bg-foreground px-4 py-2.5 text-sm font-medium text-background outline-offset-2 focus-visible:outline-2"
      >
        Try again
      </button>
    </main>
  );
}
