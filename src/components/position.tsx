import Link from "next/link";
import type { ReactNode } from "react";
import type { HOME_PATH, Role } from "@/lib/auth/roles";
import { formatNaira } from "@/lib/format";
import type { Transaction } from "@/lib/transactions/data";

export type Area = (typeof HOME_PATH)[Role];

/** What the signed-in user's organisation calls a transaction: its counterparty, or for an investee its goods. */
export const nameFor = (area: Area, { investee, commodity }: Transaction) => (area === "/investee" ? commodity : `${investee.name}, ${commodity}`);

/**
 * The three amounts that describe a position. The outstanding one is what the product exists to answer, so it
 * leads, on the one panel of a page that is in the accent. `received` words them for the investee.
 */
export function Position({ deployed, repaid, outstanding, received, children }: {
  deployed: number; repaid: number; outstanding: number; received?: boolean; children?: ReactNode;
}) {
  const share = deployed > 0 ? Math.min(Math.max(repaid / deployed, 0), 1) * 100 : 0;
  return (
    <section aria-label="Position" className={`grid rounded-[0.875rem] bg-brand text-white ${children ? "lg:grid-cols-2" : ""}`}>
      <dl className="@container flex flex-col justify-between gap-8 p-6 sm:p-8">
        <div>
          <dt className="text-sm font-medium text-white/85">{received ? "Outstanding principal" : "Outstanding exposure"}</dt><dd className="mt-1.5 text-[2.5rem] leading-none font-semibold tracking-[-0.032em] break-words @md:text-4xl">{formatNaira(outstanding)}</dd>
        </div>
        <div>
          {/* The repaid share of the capital. The two amounts under it say the same. */}
          <span aria-hidden className="mb-4 block h-1.5 overflow-hidden rounded-full bg-white/25"><span className="block h-full rounded-full bg-white" style={{ width: `${share}%` }} /></span>
          <div className="flex flex-wrap justify-between gap-x-8 gap-y-3">
            <div><dt className="text-sm text-white/85">Repaid</dt><dd className="mt-0.5 text-xl font-semibold tracking-tight">{formatNaira(repaid)}</dd></div>
            <div className="@xs:text-right"><dt className="text-sm text-white/85">{received ? "Capital received" : "Capital deployed"}</dt><dd className="mt-0.5 text-xl font-semibold tracking-tight">{formatNaira(deployed)}</dd></div>
          </div>
        </div>
      </dl>
      {children && <div className="border-t border-white/20 p-6 sm:p-8 lg:border-t-0 lg:border-l">{children}</div>}
    </section>
  );
}

const SHOWN = 4;

/** Where the outstanding amount sits, largest first. Each bar is the capital deployed; its filled part is still outstanding. */
export function OutstandingByTransaction({ transactions, area }: { transactions: Transaction[]; area: Area }) {
  const largest = transactions.toSorted((a, b) => b.outstanding - a.outstanding);
  const scale = Math.max(...transactions.map((t) => t.capitalDeployed), 1);
  return (
    <>
      <h2 className="text-sm font-medium text-white/85">Outstanding by transaction</h2>
      <ul className="mt-4 grid gap-4">
        {largest.slice(0, SHOWN).map((t) => (
          <li key={t.id}>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <Link href={`${area}/transactions/${t.id}`} className="min-w-0 truncate font-medium underline-offset-4 outline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-white">{nameFor(area, t)}</Link>
              <span className="font-semibold tabular-nums">{formatNaira(t.outstanding)}</span>
            </div>
            <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/25" style={{ width: `${(t.capitalDeployed / scale) * 100}%` }}>
              <span className="block h-full rounded-full bg-white" style={{ width: `${t.capitalDeployed > 0 ? (t.outstanding / t.capitalDeployed) * 100 : 0}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-xs text-white/80">
        {largest.length > SHOWN && `The ${SHOWN} largest of ${largest.length}. `}Bar length is the capital {area === "/investee" ? "received" : "deployed"}. The filled part is still outstanding.
      </p>
    </>
  );
}
