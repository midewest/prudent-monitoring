import type { ReactNode } from "react";
import { AlertIcon, CheckIcon } from "@/components/icons";
import { Panel, Quiet } from "@/components/panel";
import { nameFor, type Area } from "@/components/position";
import { Table, Td, Th, Tr } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatNaira, formatPeriod, formatVolume, todayInLagos } from "@/lib/format";
import { countStates, type Milestone } from "@/lib/milestones/data";
import type { Transaction } from "@/lib/transactions/data";

const VARIANT = { overdue: "bad", upcoming: "accent", met: "good", withdrawn: "neutral" } as const;
const LABEL = { overdue: "Overdue", upcoming: "Upcoming", met: "Met", withdrawn: "Withdrawn" } as const;
const MARK = {
  overdue: "border-destructive bg-destructive", upcoming: "border-primary bg-card", met: "border-good bg-good", withdrawn: "",
} as const;

const Status = ({ state }: { state: Milestone["state"] }) => <Badge variant={VARIANT[state]}>{LABEL[state]}</Badge>;

/** How far a milestone with a target has got. The figures come from verified reports and recorded repayments. */
function Progress({ milestone, unit }: { milestone: Milestone; unit: string }) {
  const { targetVolume, targetRepaid, reached, pct, state } = milestone;
  if (reached === null || pct === null) return null;
  return (
    <>
      <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-track">
        <span className={`block h-full rounded-full ${state === "met" ? "bg-good" : state === "overdue" ? "bg-destructive" : "bg-primary"}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="mt-1.5 block text-xs text-muted-foreground tabular-nums">
        {targetVolume !== null ? `${formatVolume(reached, unit)} of ${formatVolume(targetVolume, unit)} verified` : `${formatNaira(reached)} of ${formatNaira(targetRepaid ?? 0)} repaid`}
      </span>
    </>
  );
}

/** Where today and each milestone fall between the first and last dates. The list under it says the same. */
function Schedule({ transaction, milestones }: { transaction: Transaction; milestones: Milestone[] }) {
  const { startsOn, endsOn } = transaction;
  if (!startsOn || !endsOn) return null;
  const today = todayInLagos();
  const days = milestones.map((m) => m.dueDate);
  const [from, to] = [[startsOn, ...days].sort()[0], [endsOn, ...days].sort().at(-1) ?? endsOn].map((day) => Date.parse(day));
  const at = (day: string) => (to > from ? Math.min(Math.max(((Date.parse(day) - from) / (to - from)) * 100, 0), 100) : 0);
  return (
    <div aria-hidden className="mb-6 px-1.5">
      <div className="relative h-6">
        <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-track" style={{ left: `${at(startsOn)}%`, right: `${100 - at(endsOn)}%` }} />
        <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-primary" style={{ left: `${at(startsOn)}%`, width: `${Math.max(at(today) - at(startsOn), 0)}%` }} />
        {milestones.map((m) => (
          <span key={m.id} className={`absolute top-1/2 size-3.5 -translate-1/2 rounded-full border-[3px] ring-2 ring-card ${MARK[m.state]}`} style={{ left: `${at(m.dueDate)}%` }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{formatDate(startsOn)}</span><span>{formatDate(endsOn)}</span></div>
    </div>
  );
}

/** What was agreed for one transaction, in the order it falls due. `add` and `steps` are for Prudent, who alone can change them. */
export function MilestonesPanel({ transaction, milestones, reports, add, steps }: {
  transaction: Transaction; milestones: Milestone[]; reports: `/${string}/reports`;
  add?: ReactNode; steps?: (milestone: Milestone, titleId: string) => ReactNode;
}) {
  const live = milestones.filter((m) => m.state !== "withdrawn"), withdrawn = milestones.filter((m) => m.state === "withdrawn");
  const { met, overdue } = countStates(live);
  const { startsOn, endsOn, unit } = transaction;
  return (
    <Panel
      title="Milestones" action={add}
      note={live.length > 0
        ? `${met} of ${live.length} met${overdue > 0 ? `, ${overdue} overdue` : ""}.${startsOn && endsOn ? ` The transaction runs from ${formatPeriod(startsOn, endsOn)}.` : ""}`
        : undefined}
    >
      {live.length === 0 ? <Quiet>No milestones have been agreed for this transaction yet.</Quiet> : (
        <>
          <Schedule transaction={transaction} milestones={live} />
          <ol className="@container -my-4 text-sm">
            {live.map((milestone) => (
              <li key={milestone.id} className="flex gap-4 border-b py-4 last:border-b-0">
                <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full [&_svg]:size-4 ${
                  milestone.state === "met" ? "bg-good-soft text-good" : milestone.state === "overdue" ? "bg-destructive-soft text-destructive" : "border-2 border-dashed border-input"}`}
                >
                  {milestone.state === "met" ? <CheckIcon /> : milestone.state === "overdue" && <AlertIcon />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-4">
                    <p id={`milestone-${milestone.id}`} className="min-w-0 font-medium break-words">{milestone.title}</p>
                    <Status state={milestone.state} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Due {formatDate(milestone.dueDate)}
                    {milestone.completedOn && `. Completed ${formatDate(milestone.completedOn)}`}
                    {milestone.report && <>. Confirmed by <TextLink href={`${reports}/${milestone.report.id}`}>{milestone.report.summary || "a published report"}</TextLink></>}
                  </p>
                  {(milestone.pct !== null || steps) && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 empty:hidden">
                      {milestone.pct !== null && <div className="max-w-md min-w-52 flex-1"><Progress milestone={milestone} unit={unit} /></div>}
                      {steps?.(milestone, `milestone-${milestone.id}`)}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      {withdrawn.length > 0 && (
        <div className="mt-6 border-t pt-5">
          <h3 className="text-sm font-semibold">Withdrawn</h3>
          <ul className="mt-2 text-sm text-muted-foreground">
            {withdrawn.map((m) => <li key={m.id} className="border-b py-3 last:border-b-0 last:pb-0">{m.title}, due {formatDate(m.dueDate)}. Withdrawn {formatDate(m.movedAt)}.</li>)}
          </ul>
        </div>
      )}
    </Panel>
  );
}

const SHOWN = 5;

/** Across a portfolio: every milestone that is overdue, then the next to fall due. */
export function MilestonesToWatch({ milestones, transactions, area }: { milestones: Milestone[]; transactions: Transaction[]; area: Area }) {
  const overdue = milestones.filter((m) => m.state === "overdue"), upcoming = milestones.filter((m) => m.state === "upcoming");
  const { met, withdrawn } = countStates(milestones);
  const agreed = milestones.length - withdrawn;
  const shown = [...overdue, ...upcoming.slice(0, Math.max(SHOWN - overdue.length, 0))];
  return (
    <Panel
      title="Milestones to watch" flush className="mt-6" note={agreed > 0 ? `${met} of ${agreed} agreed milestones met.` : undefined}
      action={overdue.length > 0 && <Badge variant="bad">{overdue.length} overdue</Badge>}
    >
      {shown.length === 0
        ? <Quiet className="px-5 py-5 sm:px-6">{agreed === 0 ? "No milestones have been agreed yet." : "Every agreed milestone has been met."}</Quiet>
        : (
          <Table label="Milestones to watch">
            <thead><Tr><Th>Milestone</Th><Th>Due</Th><Th>Progress</Th><Th>Status</Th></Tr></thead>
            <tbody>
              {shown.map((milestone) => {
                const transaction = transactions.find((t) => t.id === milestone.transactionId);
                return transaction && (
                  <Tr key={milestone.id}>
                    <Td fill>
                      <TextLink href={`${area}/transactions/${transaction.id}`} className="block truncate font-medium">{milestone.title}</TextLink>
                      <span className="block truncate text-muted-foreground">{nameFor(area, transaction)}</span>
                    </Td>
                    <Td label="Due">{formatDate(milestone.dueDate)}</Td>
                    <Td label="Progress">
                      {milestone.pct === null
                        ? <span className="text-muted-foreground">Confirmed by a report</span>
                        : <div className="w-60 max-w-full pt-1.5"><Progress milestone={milestone} unit={transaction.unit} /></div>}
                    </Td>
                    <Td label="Status"><Status state={milestone.state} /></Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
    </Panel>
  );
}
