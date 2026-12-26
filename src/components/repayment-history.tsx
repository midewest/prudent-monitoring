import type { ReactNode } from "react";
import { Table, Td, Th, Tr } from "@/components/table";
import { outstandingExposure } from "@/lib/calculations";
import { formatDate, formatNaira } from "@/lib/format";
import type { Transaction } from "@/lib/transactions/data";

/**
 * Every repayment and reversal, newest first, with the balance each one left, for a flush panel. `correct` adds
 * a way to reverse a repayment, which only Prudent has.
 */
export function RepaymentHistory({ transaction, showRecorder, correct }: {
  transaction: Transaction; showRecorder?: boolean; correct?: (id: string) => ReactNode;
}) {
  const { capitalDeployed, repayments } = transaction;
  if (repayments.length === 0) return <p className="px-5 py-5 text-sm text-muted-foreground sm:px-6">Nothing has been repaid yet.</p>;
  return (
    <Table label="Repayments">
      <thead>
        <Tr>
          <Th>Entry</Th>{showRecorder && <Th>By</Th>}<Th amount>Amount</Th><Th amount>Outstanding afterwards</Th>
          {correct && <Th><span className="sr-only">Correct</span></Th>}
        </Tr>
      </thead>
      <tbody>
        {repayments.map((entry, i) => {
          const original = entry.reverses && repayments.find((other) => entry.reverses && other.id === entry.reverses.id);
          return (
            <Tr key={entry.id}>
              <Td>
                <span className="font-medium">{original ? `Reversal of the ${formatDate(original.recordedAt)} repayment` : "Repayment"}</span>
                <span className="block text-muted-foreground">Recorded {formatDate(entry.recordedAt)}</span>
                {entry.reversed && <span className="block text-muted-foreground">Later reversed</span>}
                {entry.reverses && <span className="block max-w-80 whitespace-pre-line break-words text-muted-foreground">{entry.reverses.reason}</span>}
              </Td>
              {showRecorder && <Td label="By">{entry.recordedBy ?? <span className="text-muted-foreground">Not known</span>}</Td>}
              <Td amount label="Amount"><strong className="font-semibold">{formatNaira(entry.amount)}</strong></Td>
              <Td amount label="Outstanding afterwards">{formatNaira(outstandingExposure(capitalDeployed, repayments.slice(0, i + 1)))}</Td>
              {correct && <Td>{!entry.reverses && !entry.reversed && correct(entry.id)}</Td>}
            </Tr>
          );
        }).reverse()}
      </tbody>
    </Table>
  );
}
