import { Panel } from "@/components/panel";
import { Table, Td, Th, Tr } from "@/components/table";
import { formatChange, formatEstimate, formatNaira, formatPercent } from "@/lib/format";
import { commodityExposure, type Markets } from "@/lib/prices/deal";
import type { Transaction } from "@/lib/transactions/data";

/** How much of a portfolio rides on each commodity's price. Hidden once everything is repaid. */
export function CommodityExposure({ transactions, markets }: { transactions: Transaction[]; markets: Markets }) {
  const rows = commodityExposure(transactions, markets, new Date());
  if (rows.length === 0) return null;
  const none = (text: string) => <span className="text-muted-foreground">{text}</span>;
  return (
    <Panel title="Commodity price exposure" flush className="mt-6" note="Principal still outstanding by commodity, and what the verified goods behind it would fetch at the latest reference price.">
      <Table label="Commodity price exposure">
        <thead><Tr><Th>Commodity</Th><Th amount>Outstanding</Th><Th>Share of exposure</Th><Th amount>Verified goods at reference price</Th><Th amount>Price over six months</Th></Tr></thead>
        <tbody>
          {rows.map((row) => (
            <Tr key={row.commodity}>
              <Td><span className="font-medium">{row.commodity}</span><span className="block text-muted-foreground">{row.count === 1 ? "1 transaction" : `${row.count} transactions`}</span></Td>
              <Td amount label="Outstanding"><strong className="font-semibold">{formatNaira(row.outstanding)}</strong></Td>
              <Td label="Share of exposure">
                <span className="block w-36">
                  <span className="tabular-nums">{formatPercent(Math.round(row.share * 10) / 10)}</span>
                  <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-track"><span className="block h-full rounded-full bg-primary" style={{ width: `${row.share}%` }} /></span>
                </span>
              </Td>
              <Td amount label="Goods at reference price">
                {row.value === null || row.cover === null ? none(row.comparable ? "Not measured" : "No comparable price") : (
                  <span>{formatEstimate(row.value)}<span className={`block ${row.cover < 1 ? "text-destructive" : "text-muted-foreground"}`}>{formatPercent(Math.round(row.cover * 100))} of outstanding</span></span>
                )}
              </Td>
              <Td amount label="Price over six months">{row.change === null ? none(row.comparable ? "Not available" : "No comparable price") : <span>{formatChange(row.change)}</span>}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      <p className="border-t bg-muted px-5 py-4 text-xs text-muted-foreground sm:px-6">Reference prices are published market figures in naira, not quotes for these goods. These are estimates, and never change exposure.</p>
    </Panel>
  );
}
