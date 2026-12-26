import { Panel } from "@/components/panel";

/** What a report says, in the words it was written in. */
export const Findings = ({ summary, findings }: { summary: string | null; findings: string | null }) => (
  <Panel title="Summary">
    <p className="max-w-[68ch] text-base whitespace-pre-line break-words">{summary || <span className="text-muted-foreground">No summary was recorded.</span>}</p>
    <h2 className="mt-6 border-t pt-5 text-lg font-semibold tracking-tight">Findings</h2>
    <p className="mt-2 max-w-[68ch] text-base whitespace-pre-line break-words">{findings || <span className="text-muted-foreground">No findings were recorded.</span>}</p>
  </Panel>
);
