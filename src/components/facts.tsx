import type { ReactNode } from "react";

/** A titled list of labelled values. */
export const Facts = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h2 className="text-lg font-semibold">{title}</h2>
    <dl className="card mt-3 px-5 text-sm">{children}</dl>
  </section>
);
export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-6 border-b py-3 last:border-b-0">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="text-right">{children}</dd>
  </div>
);
