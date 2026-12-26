import type { ReactNode } from "react";
import { Table, Td, Th } from "@/components/table";
import { outstandingExposure } from "@/lib/calculations";
import { formatDate, formatNaira } from "@/lib/format";
import type { Transaction } from "@/lib/transactions/data";

/**
 * Every repayment and reversal, newest first, with the balance each one left. `correct` adds a way to
 * reverse a repayment, which only Prudent has.
 */
export function RepaymentHistory({ transaction, showRecorder, correct }: {
  transaction: Transaction; showRecorder?: boolean; correct?: (id: string) => ReactNode;
}) {
  const { capitalDeployed, repayments } = transaction;
  if (repayments.length === 0) return <p className="mt-3 text-sm text-muted-foreground">Nothing has been repaid yet.</p>;
  return (
    <Table label="Repayments">
      <thead>
        <tr>
          <Th>Recorded</Th><Th>Entry</Th>{showRecorder && <Th>By</Th>}<Th amount>Amount</Th><Th amount>Outstanding afterwards</Th>
          {correct && <Th><span className="sr-only">Correct</span></Th>}
        </tr>
      </thead>
      <tbody>
        {repayments.map((entry, i) => {
          const original = entry.reverses && repayments.find((other) => entry.reverses && other.id === entry.reverses.id);
          return (
            <tr key={entry.id}>
              <Td>{formatDate(entry.recordedAt)}</Td>
              <Td>
                {original ? `Reversal of the ${formatDate(original.recordedAt)} repayment` : "Repayment"}
                {entry.reverses && <span className="block max-w-80 whitespace-pre-line break-words text-muted-foreground">{entry.reverses.reason}</span>}
                {entry.reversed && <span className="block text-muted-foreground">Later reversed</span>}
              </Td>
              {showRecorder && <Td>{entry.recordedBy ?? <span className="text-muted-foreground">Not known</span>}</Td>}
              <Td amount>{formatNaira(entry.amount)}</Td>
              <Td amount>{formatNaira(outstandingExposure(capitalDeployed, repayments.slice(0, i + 1)))}</Td>
              {correct && <Td>{!entry.reverses && !entry.reversed && correct(entry.id)}</Td>}
            </tr>
          );
        }).reverse()}
      </tbody>
    </Table>
  );
}
