import { Timeline } from "@/components/timeline";
import { TextLink } from "@/components/text-link";
import type { AuditEntry } from "@/lib/audit/data";
import { describe } from "@/lib/audit/describe";

/** Audit entries in words. `showTransaction` is for lists that cover more than one. */
export const AuditTimeline = ({ entries, showTransaction }: { entries: AuditEntry[]; showTransaction?: boolean }) => (
  <Timeline
    items={entries.map((entry) => ({
      id: entry.id, at: entry.at, by: entry.actor, ...describe(entry),
      record: (entry.record || (showTransaction && entry.transaction)) && (
        <>
          {entry.record && (entry.reportId ? <TextLink href={`/prudent/reports/${entry.reportId}`}>{entry.record}</TextLink> : entry.record)}
          {showTransaction && entry.transaction && (
            <TextLink href={`/prudent/transactions/${entry.transaction.id}`} className="block">{entry.transaction.name}</TextLink>
          )}
        </>
      ),
    }))}
  />
);
