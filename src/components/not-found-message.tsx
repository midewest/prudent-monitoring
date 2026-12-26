import Link from "next/link";
import type { ReactNode } from "react";
import { SearchIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";

/** Shown in place of a page that isn't there, with the way back. */
export function NotFoundMessage({ title, back, children }: { title: string; back: { href: string; label: string }; children: ReactNode }) {
  return (
    <div className="panel mx-auto mt-6 flex max-w-lg flex-col items-center px-6 py-14 text-center sm:px-10">
      <span className="grid size-12 place-items-center rounded-full bg-secondary text-muted-foreground"><SearchIcon /></span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
      <Button asChild variant="outline" className="mt-7"><Link href={back.href}>{back.label}</Link></Button>
    </div>
  );
}
