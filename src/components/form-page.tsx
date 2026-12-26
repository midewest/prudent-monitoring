import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";

/** One task on its own: a centred column with nothing beside it. */
export const FormPage = ({ back, title, note, children }: { back: { href: string; label: string }; title: string; note: ReactNode; children: ReactNode }) => (
  <div className="mx-auto max-w-2xl">
    <PageHeader back={back} title={title}>{note}</PageHeader>
    <div className="panel mt-7 p-5 sm:p-8">{children}</div>
  </div>
);
