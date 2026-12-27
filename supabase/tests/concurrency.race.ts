import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ORGS, TX, USERS, setUp } from "./harness";

/**
 * Two people acting at the same moment, on a real Postgres with separate connections. The in-process
 * database the other tests use has only one connection, so it cannot show this.
 *
 *   npm run test:race        needs Docker running. Works the same on a GitHub Actions Linux runner.
 *
 * Starts its own container with no network or open ports, and removes it afterwards.
 */
const IMAGE = process.env.RACE_IMAGE ?? "postgres:16-alpine";
const container = `prudent-race-${randomUUID().slice(0, 8)}`;
const docker = (args: string[], input?: string) => execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });

/** One connection, kept open so that a transaction can be left unfinished. */
class Session {
  private output = "";
  private readonly psql = spawn("docker", ["exec", "-i", container, "sh", "-c", "psql -U postgres -qAtX -v VERBOSITY=verbose 2>&1"]);
  constructor() { this.psql.stdout.on("data", (chunk) => { this.output += chunk; }); }

  /** Sends SQL and resolves with everything printed, errors included, once it has finished. */
  async run(sql: string): Promise<string> {
    const marker = `done-${randomUUID()}`;
    this.psql.stdin.write(`${sql};\n\\echo ${marker}\n`);
    while (!this.output.includes(marker)) {
      if (this.psql.exitCode !== null) throw new Error(`Connection closed: ${this.output}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const [printed, rest] = this.output.split(marker);
    this.output = rest.trimStart();
    return printed.trim();
  }
  /** Becomes a signed-in user, as a request through the API does. */
  signIn = (who: keyof typeof USERS) =>
    this.run(`select set_config('request.jwt.claims', '${JSON.stringify({ role: "authenticated", sub: USERS[who] })}', false) \\g /dev/null
      set role authenticated`);
  close() { this.psql.stdin.end("\\q\n"); }
}

let owner: Session;
const open: Session[] = [];
async function signedIn(who: keyof typeof USERS) {
  const session = new Session();
  open.push(session);
  await session.signIn(who);
  return session;
}

beforeAll(async () => {
  docker(["run", "--rm", "-d", "--name", container, "--network", "none", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE]);
  // It starts once to set itself up, then again for real.
  const ready = () => spawnLogs().includes("init process complete") && spawnLogs().split("ready to accept connections").length > 2;
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 200));
  docker(["exec", "-i", container, "psql", "-U", "postgres", "-qX", "-v", "ON_ERROR_STOP=1"], setUp(true).join("\n"));
  owner = new Session();
});
afterEach(() => { for (const session of open.splice(0)) session.close(); });
afterAll(() => { owner?.close(); docker(["rm", "-f", "-v", container]); });
const spawnLogs = () => execFileSync("sh", ["-c", `docker logs ${container} 2>&1`], { encoding: "utf8" });

const version = (id: string) => owner.run(`select updated_at from public.monitoring_reports where id = '${id}'`);
const signOff = (step: "verify" | "publish", id: string, seen: string) => `select public.${step}_report('${id}', '${seen}')`;
const newTransaction = () => owner.run(`insert into public.transactions (investee_org_id, investor_org_id, commodity, capital_deployed, expected_volume)
  select investee_org_id, investor_org_id, 'Race', 1000, 100 from public.transactions where id = '${TX.alpha}' returning id`);
async function report(tx: string, volume: number, verified = false) {
  const id = await owner.run(`insert into public.monitoring_reports (transaction_id, summary, reported_volume) values ('${tx}', 'race', ${volume}) returning id`);
  if (verified) await owner.run(`update public.monitoring_reports set status = 'verified' where id = '${id}'`);
  return id;
}
const status = (id: string) => owner.run(`select status from public.monitoring_reports where id = '${id}'`);
const volume = (tx: string) => owner.run(`select trim_scale(actual_volume) || ' ' || verified_report_id from public.transactions where id = '${tx}'`);
const audited = (id: string, action: string) => owner.run(`select count(*) from public.audit_log where entity_id = '${id}' and action = '${action}'`);
const addEvidence = (id: string, name = "a.pdf") =>
  `insert into public.evidence_files (report_id, storage_path, file_name) values ('${id}', '${id}/${name}', '${name}')`;

/** Leaves `first` unfinished, proves `second` is held up by it, then lets it finish. Returns what `second` got. */
async function during(first: string, second: string, connect = () => signedIn("prudent")) {
  const [a, b] = [await connect(), await connect()];
  const pid = await b.run("select pg_backend_pid()");
  await a.run("begin");
  expect(await a.run(first)).not.toContain("ERROR");
  const answer = b.run(second);
  let waiting = "";
  for (let i = 0; i < 200 && waiting !== "Lock"; i++) waiting = await owner.run(`select wait_event_type from pg_stat_activity where pid = ${pid}`);
  expect(waiting, "the second person has to wait for the first").toBe("Lock");
  await a.run("commit");
  return answer;
}

describe("two people publishing at once", () => {
  it("publishes one report once, with one volume change", async () => {
    const tx = await newTransaction();
    const id = await report(tx, 80, true);
    const step = signOff("publish", id, await version(id));
    expect(await during(step, step)).toContain("report not found or not verified");
    expect(await volume(tx)).toBe(`80 ${id}`);
    expect([await audited(id, "monitoring_reports.published"), await audited(tx, "transactions.updated")]).toEqual(["1", "1"]);
  });
  it("takes turns on two reports for one transaction, and the last one published sets the volume", async () => {
    const tx = await newTransaction();
    const [first, second] = [await report(tx, 70, true), await report(tx, 60, true)];
    expect(await during(signOff("publish", second, await version(second)), signOff("publish", first, await version(first)))).not.toContain("ERROR");
    expect(await volume(tx)).toBe(`70 ${first}`);
    expect(await owner.run(`select id from public.monitoring_reports where transaction_id = '${tx}' order by published_at desc limit 1`)).toBe(first);
  });
  it("lets exactly one of eight through", async () => {
    const tx = await newTransaction();
    const id = await report(tx, 80, true);
    const step = signOff("publish", id, await version(id));
    const everyone = await Promise.all(Array.from({ length: 8 }, () => signedIn("prudent")));
    const answers = await Promise.all(everyone.map((session) => session.run(step)));
    expect(answers.filter((answer) => !answer.includes("ERROR"))).toHaveLength(1);
    expect(await audited(tx, "transactions.updated")).toBe("1");
  });
  it("ends on the last one published when eight reports go at once", async () => {
    const everyone = await Promise.all(Array.from({ length: 8 }, () => signedIn("prudent")));
    for (let round = 0; round < 5; round++) {
      const tx = await newTransaction();
      const steps: string[] = [];
      for (let i = 1; i <= 8; i++) { const id = await report(tx, i * 10, true); steps.push(signOff("publish", id, await version(id))); }
      const answers = await Promise.all(everyone.map((session, i) => session.run(steps[i])));
      expect(answers.join("")).not.toContain("ERROR");
      const last = await owner.run(`select trim_scale(reported_volume) || ' ' || id from public.monitoring_reports where transaction_id = '${tx}' order by published_at desc limit 1`);
      expect(await volume(tx)).toBe(last);
    }
  });
});

describe("what others see while a report is being published", () => {
  const seenBy = async (tx: string, id: string) => {
    const investor = await signedIn("investorA");
    return investor.run(`select coalesce(t.actual_volume::float::text, 'none'), (select count(*) from public.monitoring_reports r where r.id = '${id}'),
      (select count(*) from public.risk_alerts a where a.transaction_id = t.id) from public.transactions t where t.id = '${tx}'`);
  };
  it("is nothing until it is finished, then the report, volume and alert together", async () => {
    const tx = await newTransaction();
    const id = await report(tx, 80, true);
    const prudent = await signedIn("prudent");
    await prudent.run("begin");
    await prudent.run(signOff("publish", id, await version(id)));
    expect(await seenBy(tx, id)).toBe("none|0|0");
    await prudent.run("commit");
    expect(await seenBy(tx, id)).toBe("80|1|1");
  });
  it("is nothing if the connection dies part-way", async () => {
    const tx = await newTransaction();
    const id = await report(tx, 80, true);
    const prudent = await signedIn("prudent");
    const pid = await prudent.run("select pg_backend_pid()");
    await prudent.run("begin");
    await prudent.run(signOff("publish", id, await version(id)));
    await owner.run(`select pg_terminate_backend(${pid}, 5000)`);
    expect([await status(id), await seenBy(tx, id), await audited(id, "monitoring_reports.published")]).toEqual(["verified", "none|0|0", "0"]);
  });
});

describe("a report changing while it is being verified", () => {
  it("is not verified if its figure changed first", async () => {
    const id = await report(await newTransaction(), 80);
    const answer = await during(`update public.monitoring_reports set reported_volume = 800 where id = '${id}'`, signOff("verify", id, await version(id)));
    expect(answer).toContain("PT409");
    expect(await status(id)).toBe("draft");
  });
  it("is not verified if evidence was added first", async () => {
    const id = await report(await newTransaction(), 80);
    expect(await during(addEvidence(id), signOff("verify", id, await version(id)))).toContain("PT409");
    expect(await status(id)).toBe("draft");
  });
  it("cannot be edited, or gain evidence, once verification has started", async () => {
    for (const [change, refusal] of [
      [(id: string) => `update public.monitoring_reports set reported_volume = 800 where id = '${id}'`, "verified reports cannot be edited"],
      [(id: string) => addEvidence(id), "evidence can only change while its report is a draft"],
    ] as const) {
      const id = await report(await newTransaction(), 80);
      expect(await during(signOff("verify", id, await version(id)), change(id))).toContain(refusal);
      expect(await owner.run(`select status, trim_scale(reported_volume), (select count(*) from public.evidence_files where report_id = r.id)
        from public.monitoring_reports r where id = '${id}'`)).toBe("verified|80|0");
    }
  });
  it("still accepts two pieces of evidence added at once", async () => {
    const id = await report(await newTransaction(), 80);
    expect(await during(addEvidence(id, "a.pdf"), addEvidence(id, "b.pdf"))).not.toContain("ERROR");
    expect(await owner.run(`select count(*) from public.evidence_files where report_id = '${id}'`)).toBe("2");
  });
});

describe("a transaction being corrected while someone else acts on it", () => {
  const FIXED = "are fixed once a report is published or a repayment recorded", CHANGED = "changed after it was opened";
  /** Moves the transaction to Investor B with a new capital, from the details it was created with. */
  const correct = (tx: string, capital = 900) => `select public.update_transaction_details(id, investee_org_id, '${ORGS.investorB}', commodity, ${capital}, unit, null, null, null,
    jsonb_build_object('investee', investee_org_id, 'investor', '${ORGS.investorA}', 'commodity', commodity, 'capital', 1000, 'unit', unit, 'activity', null, 'starts', null, 'ends', null))
    from public.transactions where id = '${tx}'`;
  const repay = (tx: string) => `select public.record_repayment('${tx}', 1000, 'NGN', '${randomUUID()}', 1000)`;
  const milestone = (tx: string, amount: number) => `insert into public.milestones (transaction_id, title, due_date, target_repaid) values ('${tx}', 'race', '2027-01-01', ${amount})`;
  const stands = (tx: string) => owner.run(`select trim_scale(capital_deployed), investor_org_id = '${ORGS.investorA}', (select count(*) from public.repayments where transaction_id = t.id) from public.transactions t where id = '${tx}'`);

  it("is refused once a repayment or report is in progress, even one that measured nothing", async () => {
    const tx = await newTransaction();
    expect(await during(repay(tx), correct(tx))).toContain(FIXED);
    expect(await stands(tx)).toBe("1000|t|1");
    for (const measured of [80, "null"]) {
      const other = await newTransaction();
      const id = await report(other, measured as number, true);
      expect(await during(signOff("publish", id, await version(id)), correct(other)), String(measured)).toContain(FIXED);
      expect(await stands(other)).toBe("1000|t|0");
    }
  });
  it("comes first when it was started first, and the repayment is checked against the new capital", async () => {
    const tx = await newTransaction();
    expect(await during(correct(tx), repay(tx))).toContain("ERROR");
    expect(await stands(tx)).toBe("900|f|0");
  });
  it("isn't overwritten by a second person's correction", async () => {
    const tx = await newTransaction();
    expect(await during(correct(tx), correct(tx, 800))).toContain(CHANGED);
    expect(await stands(tx)).toBe("900|f|0");
  });
  it("never leaves a repayment milestone above the capital, whichever comes first", async () => {
    const [first, second] = [await newTransaction(), await newTransaction()];
    expect(await during(correct(first), milestone(first, 1000))).toContain("cannot be more than the capital deployed");
    expect(await during(milestone(second, 1000), correct(second))).toContain("a repayment milestone is more than this capital");
  });
});

describe("two people recording repayments at once", () => {
  const TRANSFER = "the outstanding principal changed after it was opened";
  /** New transactions have 1,000 outstanding. */
  const repay = (tx: string, amount: number, seen = 1000, key: string = randomUUID()) => `select public.record_repayment('${tx}', ${amount}, 'NGN', '${key}', ${seen})`;
  const position = (tx: string) => owner.run(`select trim_scale(public.outstanding_principal(t)), (select count(*) from public.repayments r where r.transaction_id = t.id),
    (select count(*) from public.audit_log a where a.action = 'repayments.created' and a.metadata ->> 'transaction_id' = t.id::text) from public.transactions t where id = '${tx}'`);
  const eightAtOnce = async (step: (i: number) => string) => {
    const everyone = await Promise.all(Array.from({ length: 8 }, () => signedIn("prudent")));
    return Promise.all(everyone.map((session, i) => session.run(step(i))));
  };

  it("records one transfer once when two people enter it from the same balance", async () => {
    const tx = await newTransaction();
    expect(await during(repay(tx, 600), repay(tx, 600))).toContain(TRANSFER);
    expect(await position(tx)).toBe("400|1|1");
  });
  it("lets one of eight different repayments through, and the others once they have looked again", async () => {
    const tx = await newTransaction();
    const answers = await eightAtOnce((i) => repay(tx, 100 + i));
    expect(answers.filter((answer) => answer.includes("PT409"))).toHaveLength(7);
    expect((await position(tx)).endsWith("|1|1")).toBe(true);
  });
  it("records a form sent eight times once, and gives every sender the same answer", async () => {
    const tx = await newTransaction(), key = randomUUID();
    const answers = await eightAtOnce(() => repay(tx, 1000, 1000, key));
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(await position(tx)).toBe("0|1|1");
  });
  it("never passes the principal, even writing straight to the table", async () => {
    const straight = (to: string, amount: number) => `insert into public.repayments (transaction_id, amount, idempotency_key) values ('${to}', ${amount}, gen_random_uuid())`;
    const asOwner = async () => { const session = new Session(); open.push(session); return session; };
    const overlapping = await newTransaction();
    expect(await during(straight(overlapping, 600), straight(overlapping, 600), asOwner)).toContain("cannot exceed the outstanding principal");
    expect(await position(overlapping)).toBe("400|1|1");

    const tx = await newTransaction();
    const everyone = await Promise.all(Array.from({ length: 8 }, asOwner));
    const answers = await Promise.all(everyone.map((session) => session.run(straight(tx, 300))));
    expect(answers.filter((answer) => answer.includes("cannot exceed the outstanding principal"))).toHaveLength(5);
    expect(await position(tx)).toBe("100|3|3");
  });
  it("shows others nothing until it is finished", async () => {
    const tx = await newTransaction();
    const [prudent, investor] = [await signedIn("prudent"), await signedIn("investorA")];
    const seen = () => investor.run(`select trim_scale(public.outstanding_principal(t)) from public.transactions t where id = '${tx}'`);
    await prudent.run("begin");
    await prudent.run(repay(tx, 250));
    expect(await seen()).toBe("1000");
    await prudent.run("commit");
    expect(await seen()).toBe("750");
  });
});

describe("two people reversing a repayment at once", () => {
  const undo = (id: string, key: string = randomUUID()) => `select public.reverse_repayment('${id}', 'Entered twice', '${key}')`;
  /** A new transaction with 1,000 deployed and one repayment on it. */
  async function repaid(amount: number) {
    const tx = await newTransaction();
    return { tx, id: await owner.run(`insert into public.repayments (transaction_id, amount, idempotency_key) values ('${tx}', ${amount}, gen_random_uuid()) returning id`) };
  }
  const position = (tx: string) => owner.run(`select trim_scale(public.outstanding_principal(t)), (select count(*) from public.repayments r where r.reverses_id is not null and r.transaction_id = t.id),
    (select count(*) from public.audit_log a where a.action = 'repayments.reversed' and a.metadata ->> 'transaction_id' = t.id::text) from public.transactions t where id = '${tx}'`);
  const eight = async (step: () => string) => {
    const everyone = await Promise.all(Array.from({ length: 8 }, () => signedIn("prudent")));
    return Promise.all(everyone.map((session) => session.run(step())));
  };

  it("reverses it once", async () => {
    const { tx, id } = await repaid(600);
    expect(await during(undo(id), undo(id))).toContain("already been reversed");
    expect(await position(tx)).toBe("1000|1|1");
  });
  it("lets one of eight people through, and gives one form sent eight times the same answer", async () => {
    const people = await repaid(600);
    expect((await eight(() => undo(people.id))).filter((answer) => answer.includes("already been reversed"))).toHaveLength(7);
    expect(await position(people.tx)).toBe("1000|1|1");
    const form = await repaid(600), key = randomUUID();
    const answers = await eight(() => undo(form.id, key));
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(await position(form.tx)).toBe("1000|1|1");
  });
  it("counts a reversal in progress before deciding on a new repayment", async () => {
    const { tx, id } = await repaid(1000);
    const again = (seen: number) => `select public.record_repayment('${tx}', 400, 'NGN', gen_random_uuid(), ${seen})`;
    expect(await during(undo(id), again(0))).toContain("PT409"); // entered against the balance before the reversal
    expect(await position(tx)).toBe("1000|1|1");
  });
  it("cannot be done twice by writing straight to the table", async () => {
    const { tx, id } = await repaid(600);
    const straight = `insert into public.repayments (transaction_id, amount, reverses_id, reason, idempotency_key) values ('${tx}', -600, '${id}', 'x', gen_random_uuid())`;
    const asOwner = async () => { const session = new Session(); open.push(session); return session; };
    expect(await during(straight, straight, asOwner)).toContain("uq_reversed_once");
    expect(await position(tx)).toBe("1000|1|1");
  });
});

describe("alerts while several things change at once", () => {
  const alerts = (tx: string) => owner.run(`select coalesce(string_agg(status || ' ' || trim_scale(actual_volume) || '/' || trim_scale(expected_volume) || ' over ' || trim_scale(threshold_pct), ', ' order by created_at), 'none')
    from public.risk_alerts where transaction_id = '${tx}'`);
  const setTerms = (tx: string, set: string) => `update public.transactions set ${set} where id = '${tx}'`;

  it("opens one alert when eight breaching reports are published together, for the last of them", async () => {
    const tx = await newTransaction();
    const steps: string[] = [];
    for (let i = 1; i <= 8; i++) { const id = await report(tx, i * 10, true); steps.push(signOff("publish", id, await version(id))); }
    const everyone = await Promise.all(steps.map(() => signedIn("prudent")));
    expect((await Promise.all(everyone.map((session, i) => session.run(steps[i])))).join("")).not.toContain("ERROR");
    const [last] = (await volume(tx)).split(" ");
    expect(await alerts(tx)).toBe(`open ${last}/100 over 10`);
  });
  it("uses both the new threshold and the new measurement, whichever lands first", async () => {
    for (const thresholdFirst of [true, false]) {
      const tx = await newTransaction();
      const id = await report(tx, 80, true);
      const steps = [setTerms(tx, "deviation_threshold_pct = 25"), signOff("publish", id, await version(id))];
      if (!thresholdFirst) steps.reverse();
      expect(await during(steps[0], steps[1])).not.toContain("ERROR");
      expect(await alerts(tx)).toBe(thresholdFirst ? "none" : "mitigated 80/100 over 25");
    }
  });
  it("and repayments do not disturb each other", async () => {
    const tx = await newTransaction();
    const id = await report(tx, 80, true);
    expect(await during(signOff("publish", id, await version(id)), `select public.record_repayment('${tx}', 400, 'NGN', gen_random_uuid(), 1000)`)).not.toContain("ERROR");
    expect(await alerts(tx)).toBe("open 80/100 over 10");
    expect(await owner.run(`select trim_scale(public.outstanding_principal(t)) from public.transactions t where id = '${tx}'`)).toBe("600");
  });
});

describe("two people updating or reviewing prices at once", () => {
  /** The server's own connection, which is the only one that can save prices. */
  const server = async () => {
    const session = new Session();
    open.push(session);
    await session.run("set role service_role");
    return session;
  };
  const update = (series: string, value: number, published: string, unusual = true) => `select public.record_price_update('${USERS.prudent}', 'Eurostat', 'x', '${published}', '${JSON.stringify([{
    commodity: "Race", series_code: series, description: "x", month: "2026-10-01", trade_value: value, trade_quantity: 10, change_pct: null, implausible: false, unusual_move: unusual }])}')`;
  const prices = (series: string) => owner.run(`select string_agg(trim_scale(price)::text, ' ' order by published_at) from public.commodity_prices where series_code = '${series}'`);
  const [DECEMBER, JANUARY] = ["2026-12-16T10:00:00Z", "2027-01-18T10:00:00Z"];

  it("saves each figure once, and records both attempts", async () => {
    const answer = await during(update("once", 100, DECEMBER), update("once", 100, DECEMBER), server);
    expect(JSON.parse(answer)).toMatchObject({ saved: [], unchanged: 1, problems: [] });
    expect(await prices("once")).toBe("100");
    expect(await owner.run("select count(*) from public.audit_log where action = 'commodity_prices.updated' and metadata::text ~ '\"(saved|unchanged)\"' and (metadata -> 'saved' @> '[{\"series\": \"once\"}]' or metadata ->> 'unchanged' = '1')")).toBe("2");
  });
  it("never puts an older release on top of a newer one", async () => {
    const answer = await during(update("late", 200, JANUARY), update("late", 100, DECEMBER), server);
    expect(JSON.parse(answer)).toMatchObject({ saved: [], problems: [{ problem: "differs from the saved figure without a newer release" }] });
    expect(await prices("late")).toBe("200");
  });
  it("takes the first decision on a flagged figure, and tells the second person", async () => {
    await (await server()).run(update("review", 100, DECEMBER));
    const id = await owner.run("select id from public.commodity_prices where series_code = 'review'");
    const decide = (decision: string) => `select public.review_price('${USERS.prudent}', '${id}', null, '${decision}', 'Checked')`;
    expect(await during(decide("rejected"), decide("accepted"), server)).toContain("This was reviewed after you opened it");
    expect(await owner.run(`select review_decision || ' ' || is_published from public.commodity_prices where id = '${id}'`)).toBe("rejected false");
    expect([await audited(id, "commodity_prices.rejected"), await audited(id, "commodity_prices.accepted")]).toEqual(["1", "0"]);
  });

  const plain = async (series: string) => {
    await (await server()).run(update(series, 100, DECEMBER, false));
    return owner.run(`select id from public.commodity_prices where series_code = '${series}'`);
  };
  const setWithdrawn = (id: string, off: boolean) => `select public.set_price_withdrawn('${USERS.prudent}', '${id}', ${off}, 'Checked')`;
  const decisions = async (id: string) => [await audited(id, "commodity_prices.withdrawn"), await audited(id, "commodity_prices.reinstated")];
  const shown = (series: string) => owner.run(`select string_agg(trim_scale(price) || ' ' || is_published, ', ' order by published_at) from public.commodity_prices where series_code = '${series}'`);

  it("takes the first of two withdrawals, then the first of two reinstatements", async () => {
    const id = await plain("twice");
    expect(await during(setWithdrawn(id, true), setWithdrawn(id, true), server)).toContain("This was changed after you opened it");
    expect([await shown("twice"), await decisions(id)]).toEqual(["100 false", ["1", "0"]]);
    expect(await during(setWithdrawn(id, false), setWithdrawn(id, false), server)).toContain("This was changed after you opened it");
    expect([await shown("twice"), await decisions(id)]).toEqual(["100 true", ["1", "1"]]);
  });
  it("applies a withdrawal and a reinstatement in turn, and records both", async () => {
    const id = await plain("opposite");
    expect(await during(setWithdrawn(id, true), setWithdrawn(id, false), server)).not.toContain("ERROR");
    expect([await shown("opposite"), await decisions(id)]).toEqual(["100 true", ["1", "1"]]);
  });
  it("an update that lands during a withdrawal doesn't bring the figure back", async () => {
    const id = await plain("refresh");
    expect(JSON.parse(await during(setWithdrawn(id, true), update("refresh", 100, JANUARY, false), server))).toMatchObject({ saved: [], unchanged: 1 });
    expect(await shown("refresh")).toBe("100 false");
  });
  it("a withdrawal made during an update applies to the figure that was on screen, not the one replacing it", async () => {
    const id = await plain("replaced");
    expect(await during(update("replaced", 200, JANUARY, false), setWithdrawn(id, true), server)).not.toContain("ERROR");
    expect([await shown("replaced"), await decisions(id)]).toEqual(["100 false, 200 true", ["1", "0"]]);
  });
});

describe("agreed prices, market prices and price alerts at once", () => {
  const server = async () => { const session = new Session(); open.push(session); await session.run("set role service_role"); return session; };
  let series: string;
  /** Sesame per tonne in September and October 2026, in euros at 1,000 naira each. */
  const market = (september: number, october: number, published: string) => `select public.record_price_update('${USERS.prudent}', 'Eurostat', 'x', '${published}', '${JSON.stringify([["2026-09-01", september], ["2026-10-01", october]].map(([month, value]) => (
    { commodity: "Sesame", series_code: series, description: "x", month, trade_value: value, trade_quantity: 10, change_pct: null, implausible: false, unusual_move: false })))}')`;
  const rates = (naira: number) => `select public.record_exchange_rates('${USERS.prudent}', 'x', 'x', '${JSON.stringify(["2026-09-01", "2026-10-01"].map((month) => ({ currency: "NGN", month, per_euro: naira })))}')`;
  const deal = async (terms = "null, 10") => {
    const id = await newTransaction();
    await owner.run(`update public.transactions set commodity = 'Sesame', purchase_price = 1, selling_price = 2, other_costs = 0, (priced_on, price_alert_pct) = (select ${terms}) where id = '${id}' and ${!terms.startsWith("null")}`);
    if (terms.startsWith("null")) await owner.run(`update public.transactions set commodity = 'Sesame' where id = '${id}'`);
    return id;
  };
  const priceIt = (id: string, threshold = 10) => `update public.transactions set purchase_price = 1, selling_price = 2, other_costs = 0, priced_on = '2026-09-15', price_alert_pct = ${threshold} where id = '${id}'`;
  const alerts = (id: string) => owner.run(`select coalesce(string_agg(status || ' ' || trim_scale(base_price) || ' to ' || trim_scale(latest_price) || ' over ' || trim_scale(threshold_pct), ', ' order by created_at), 'none')
    from public.risk_alerts where transaction_id = '${id}' and kind = 'price_fall'`);
  beforeAll(async () => { series = await owner.run("select private.benchmark_series('Sesame')"); });

  it("saves each exchange rate once, and records both attempts", async () => {
    expect(JSON.parse(await during(rates(1000), rates(1000), server))).toMatchObject({ rates_saved: 0, unchanged: 2, problems: [] });
    expect(await owner.run("select count(*) || ' ' || sum(per_euro)::int from public.exchange_rates")).toBe("2 2000");
    expect(await owner.run("select count(*) from public.audit_log where action = 'commodity_prices.rates_updated'")).toBe("2");
  });
  it("raises the alert whichever lands first, the agreed prices or the market's fall", async () => {
    // Prudent changes the deal while the server saves prices, so the two connections differ.
    for (const [dealFirst, published] of [[true, "2026-12-16T10:00:00Z"], [false, "2027-01-18T10:00:00Z"]] as const) {
      const id = await deal(dealFirst ? "date '2026-09-15', 50" : undefined);
      const prices = market(1000, dealFirst ? 800 : 700, published), terms = priceIt(id);
      const people = dealFirst ? [() => signedIn("prudent"), server] : [server, () => signedIn("prudent")];
      expect(await during(dealFirst ? terms : `${prices}`, dealFirst ? prices : `${terms}`, () => people.shift()!())).not.toContain("ERROR");
      expect(await alerts(id)).toBe(`open 1000000 to ${dealFirst ? 800000 : 700000} over 10`);
    }
  });
  it("opens one alert when eight people change the same deal together", async () => {
    const id = await deal();
    const everyone = await Promise.all(Array.from({ length: 8 }, () => signedIn("prudent")));
    expect((await Promise.all(everyone.map((session, i) => session.run(priceIt(id, i + 1))))).join("")).not.toContain("ERROR");
    expect((await alerts(id)).split(", ")).toHaveLength(1);
    expect(await alerts(id)).toBe(`open 1000000 to 700000 over ${await owner.run(`select trim_scale(price_alert_pct) from public.transactions where id = '${id}'`)}`);
  });
  it("doesn't deadlock when a report is published during a market update", async () => {
    const id = await deal("date '2026-09-15', 10"), draft = await report(id, 80, true);
    const people = [() => signedIn("prudent"), server];
    expect(await during(signOff("publish", draft, await version(draft)), market(1000, 650, "2027-02-16T10:00:00Z"), () => people.shift()!())).not.toContain("ERROR");
    expect(await alerts(id)).toBe("open 1000000 to 650000 over 10");
    expect(await owner.run(`select count(*) from public.risk_alerts where transaction_id = '${id}' and kind = 'shortfall' and status = 'open'`)).toBe("1");
  });
});

describe("two people amending at once", () => {
  const amend = (tx: string, original: string, volume: number) =>
    `insert into public.monitoring_reports (transaction_id, summary, reported_volume, amends_id, amendment_reason) values ('${tx}', 'amended', ${volume}, '${original}', 'Misread')`;
  const published = async (tx: string, amount: number) => {
    const id = await report(tx, amount, true);
    expect(await (await signedIn("prudent")).run(signOff("publish", id, await version(id)))).not.toContain("ERROR");
    return id;
  };
  it("lets one start an amendment, and refuses the other", async () => {
    const tx = await newTransaction(), original = await published(tx, 90);
    expect(await during(amend(tx, original, 91), amend(tx, original, 92))).toContain("uq_amended_once");
    expect(await owner.run(`select string_agg(reported_volume::int::text, ' ') from public.monitoring_reports where amends_id = '${original}'`)).toBe("91");
  });
  it("keeps the newer measurement when an old report's correction is published beside it, in either order", async () => {
    for (const correctionFirst of [true, false]) {
      const tx = await newTransaction(), original = await published(tx, 90);
      await owner.run(amend(tx, original, 95));
      const correction = await owner.run(`update public.monitoring_reports set status = 'verified' where amends_id = '${original}' returning id`), newer = await report(tx, 70, true);
      const steps = [signOff("publish", correction, await version(correction)), signOff("publish", newer, await version(newer))];
      if (!correctionFirst) steps.reverse();
      expect(await during(steps[0], steps[1])).not.toContain("ERROR");
      expect(await volume(tx)).toBe(`70 ${newer}`);
    }
  });
});
