"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="panel w-full max-w-lg px-6 py-12 text-center sm:px-10">
        <h1 className="text-2xl font-semibold tracking-tight">We couldn&apos;t load this page</h1>
        <p className="mt-2 mb-7 text-sm text-muted-foreground">This is usually a brief connection problem.</p>
        <Button onClick={() => retry()}>Try again</Button>
      </div>
    </main>
  );
}
