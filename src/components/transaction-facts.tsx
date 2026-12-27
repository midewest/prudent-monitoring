import type { ReactNode } from "react";
import { Fact, Facts, LongFact } from "@/components/facts";
import { Panel } from "@/components/panel";
import { formatDate } from "@/lib/format";
import type { Investee } from "@/lib/investees/data";
import type { Transaction } from "@/lib/transactions/data";

const Missing = () => <span className="text-muted-foreground">Not recorded</span>;

/** What a transaction is: who is in it, what the capital is for, and between which dates. */
export const TransactionFacts = ({ transaction, action, investee }: { transaction: Transaction; action?: ReactNode; investee?: ReactNode }) => (
  <Facts title="Transaction details" action={action}>
    <LongFact label="Commercial activity">{transaction.activity ?? <Missing />}</LongFact>
    <Fact label="Investee">{investee ?? transaction.investee.name}</Fact>
    <Fact label="Investor">{transaction.investor.name}</Fact>
    <Fact label="Commodity">{transaction.commodity}</Fact>
    <Fact label="Starts">{transaction.startsOn ? formatDate(transaction.startsOn) : <Missing />}</Fact>
    <Fact label="Ends">{transaction.endsOn ? formatDate(transaction.endsOn) : <Missing />}</Fact>
  </Facts>
);

/** An investee's profile. Prudent keeps it, and the business and its investors can read it. */
export function InvesteeFacts({ investee, title, action }: { investee: Investee; title: string; action?: ReactNode }) {
  const [mailbox, domain] = investee.contactEmail?.split("@") ?? [];
  return (
    <Facts title={title} action={action}>
      <Fact label="Sector">{investee.sector ?? <Missing />}</Fact>
      <Fact label="Location">{investee.location ?? <Missing />}</Fact>
      <Fact label="Registration">{investee.registrationNumber ?? <Missing />}</Fact>
      <Fact label="Contact">{investee.contactName ?? <Missing />}</Fact>
      <Fact label="Email">{mailbox ? <>{mailbox}<wbr />@{domain}</> : <Missing />}</Fact>
    </Facts>
  );
}

/** Tells an investee who can read its records, and that it isn't the one who decides. */
export const WhoHasAccess = ({ investor }: { investor: string }) => (
  <Panel title="Who has access">
    <ul className="-my-3 text-sm">
      <li className="border-b py-3"><strong className="block font-medium">{investor}</strong><span className="text-muted-foreground">Your investor. Reads this transaction, its milestones, repayments and published reports with their evidence.</span></li>
      <li className="py-3"><strong className="block font-medium">Prudent</strong><span className="text-muted-foreground">Verifies and keeps these records.</span></li>
    </ul>
    <p className="mt-5 rounded-xl bg-muted p-4 text-sm">Your investor&apos;s access is part of the agreement, so it can&apos;t be removed from this account.</p>
  </Panel>
);
