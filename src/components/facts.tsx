import type { ReactNode } from "react";
import { Panel } from "@/components/panel";

/** A titled list of labelled values. */
export const Facts = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <Panel title={title} action={action}><dl className="-my-3 text-sm">{children}</dl></Panel>
);
export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-6 border-b py-3 last:border-b-0">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="max-w-[72%] shrink-0 text-right font-medium [&_span]:font-normal">{children}</dd>
  </div>
);
/** For a value that is a sentence or more, under its label. */
export const LongFact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="border-b py-3 last:border-b-0">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 break-words">{children}</dd>
  </div>
);
