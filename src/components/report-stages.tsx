import { CheckIcon } from "@/components/icons";
import type { ReportStatus } from "@/lib/reports/data";

const STAGES: { status: ReportStatus; name: string; meaning: string }[] = [
  { status: "draft", name: "Draft", meaning: "Prudent only" },
  { status: "verified", name: "Verified", meaning: "Signed off" },
  { status: "published", name: "Published", meaning: "Shared and final" },
];

/** How far a report has come on the only path it can take. */
export function ReportStages({ status }: { status: ReportStatus }) {
  const reached = STAGES.findIndex((stage) => stage.status === status);
  return (
    <ol aria-label="Progress" className="grid grid-cols-3">
      {STAGES.map(({ name, meaning }, i) => {
        const done = i < reached || status === "published", current = i === reached;
        return (
          <li key={name} aria-current={current ? "step" : undefined} className="group relative min-w-0 pr-3">
            {/* The way to the next stage, filled once it has been taken. */}
            <span aria-hidden className={`absolute top-3.5 left-9 right-2 h-0.5 rounded-full group-last:hidden ${i < reached ? "bg-primary" : "bg-border"}`} />
            <span aria-hidden className={`grid size-7 place-items-center rounded-full text-xs font-semibold ${done ? "bg-primary text-primary-foreground" : current ? "border-2 border-primary text-link" : "border-2 text-muted-foreground"}`}>
              {done ? <CheckIcon className="size-4 stroke-[2.5]" /> : i + 1}
            </span>
            <span className={`mt-2.5 block text-sm font-semibold ${done || current ? "" : "text-muted-foreground"}`}>{name}</span>
            <span className="block text-xs text-muted-foreground">{meaning}</span>
          </li>
        );
      })}
    </ol>
  );
}
