import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { outstandingExposure } from "../../src/lib/calculations";
import { MODES, TX, TestDb, USERS, publishVolume, repay as record, reverse } from "./harness";

describe.each(MODES)("repayments ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const repay = (amount: string | number | null, options?: Parameters<typeof record>[2]) => record(db, amount, options);
  const outstanding = async (tx = TX.alpha) =>
    (await db.as<{ o: number }>("investorA", `select (t.capital_deployed - coalesce(sum(r.amount), 0))::float8 o
      from public.transactions t left join public.repayments r on r.transaction_id = t.id where t.id = $1 group by t.id`, [tx]))[0].o;

  it("reduces the investor's outstanding exposure and records who entered it", async () => {
    expect(await outstanding()).toBe(80_000_000);
    const id = await repay(5_000_000);
    expect(await outstanding()).toBe(75_000_000);
    expect((await db.as("prudent", "select recorded_by from public.repayments where id = $1", [id]))[0].recorded_by).toBe(USERS.prudent);
  });
  it("rejects invalid amounts", async () => {
    await expect(repay(0)).rejects.toThrow(/greater than zero/);
    await expect(repay(-5)).rejects.toThrow(/greater than zero/);
    await expect(repay(null)).rejects.toThrow(/greater than zero/);
    await expect(repay("0.001")).rejects.toThrow(/two decimal places/);
    await expect(repay("NaN")).rejects.toThrow(/greater than zero/);
    expect(await outstanding()).toBe(80_000_000);
  });
  it("never lets repayments exceed the outstanding principal", async () => {
    await expect(repay(999_000_000)).rejects.toThrow(/exceed the outstanding/);
    await expect(repay("80000000.01")).rejects.toThrow(/exceed the outstanding/);
    await repay(80_000_000);
    expect(await outstanding()).toBe(0);
    await expect(repay("0.01")).rejects.toThrow(/exceed the outstanding/);
  });
  it("rejects a different currency, and a transaction in one", async () => {
    await expect(repay(5, { currency: "USD" })).rejects.toThrow(/must match the transaction currency/);
    await expect(db.as("postgres", `update public.transactions set currency = 'USD' where id = '${TX.alpha}'`)).rejects.toThrow(/currency_check/);
  });
  it("rejects an unknown transaction or a missing key", async () => {
    await expect(repay(5, { tx: randomUUID() })).rejects.toThrow(/transaction not found/);
    await expect(repay(5, { key: null })).rejects.toThrow(/idempotency key is required/);
  });

  describe("duplicate submissions", () => {
    it("the same key records once and returns the original, even after full payoff", async () => {
      const key = randomUUID();
      const first = await repay(80_000_000, { key });
      expect(await repay(80_000_000, { key })).toBe(first);
      expect(await outstanding()).toBe(0);
    });
    it("the same key cannot be reused for a different repayment", async () => {
      const key = randomUUID();
      await repay(5, { key });
      await expect(repay(6, { key })).rejects.toThrow(/already used/);
      await expect(repay(5, { key, tx: TX.meridian })).rejects.toThrow(/already used/);
    });
    it("is enforced by a unique constraint, not only by the function", async () => {
      const insert = `insert into public.repayments (transaction_id, amount, idempotency_key) values ('${TX.alpha}', 1, '${randomUUID()}')`;
      await db.as("postgres", insert);
      await expect(db.as("postgres", insert)).rejects.toThrow(/repayments_idempotency_key_key/);
    });
  });

  describe("someone else recording at the same time", () => {
    const from = (seen: number | null, amount: number, key = randomUUID()) =>
      db.as<{ id: string }>("prudent", "select public.record_repayment($1, $2, 'NGN', $3, $4) as id", [TX.alpha, amount, key, seen]);

    it("refuses a repayment entered against an old balance, so the same transfer is not recorded twice", async () => {
      await from(80_000_000, 10_000_000);
      const again = from(80_000_000, 10_000_000);
      await expect(again).rejects.toMatchObject({ code: "PT409" });
      await expect(from(null, 1)).rejects.toMatchObject({ code: "PT409" });
      expect(await outstanding()).toBe(70_000_000);
      await from(70_000_000, 10_000_000); // a second, separate repayment of the same amount
      expect(await outstanding()).toBe(60_000_000);
    });
    it("still answers a repeated submission with the repayment it already recorded", async () => {
      const key = randomUUID();
      const [first] = await from(80_000_000, 10_000_000, key);
      expect(await from(80_000_000, 10_000_000, key)).toEqual([first]);
      expect(await outstanding()).toBe(70_000_000);
    });
  });

  describe("the limit on the table itself, for every role including the database owner", () => {
    const insert = (...rows: [amount: string, currency?: string][]) => db.as("postgres", `insert into public.repayments (transaction_id, amount, currency, idempotency_key)
      values ${rows.map(([amount, currency = "NGN"]) => `('${TX.alpha}', '${amount}', '${currency}', gen_random_uuid())`)}`);

    it("never lets repayments add up to more than was deployed", async () => {
      await expect(insert(["80000000.01"])).rejects.toThrow(/exceed the outstanding/);
      await expect(insert(["50000000"], ["30000000.01"])).rejects.toThrow(/exceed the outstanding/);
      expect(await outstanding()).toBe(80_000_000);
      await insert(["50000000"], ["30000000"]);
      expect(await outstanding()).toBe(0);
    });
    it("refuses another currency, and an amount that is not a number", async () => {
      await expect(insert(["1", "USD"])).rejects.toThrow(/must match the transaction currency/);
      await expect(insert(["NaN"])).rejects.toThrow(/repayments_amount_is_a_number/);
      for (const column of ["capital_deployed", "expected_volume"]) {
        await expect(db.as("postgres", `update public.transactions set ${column} = 'NaN'`), column).rejects.toThrow(/is_a_number/);
      }
    });
    it("keeps every recorded repayment as it was", async () => {
      for (const sql of ["update public.repayments set amount = 1", "delete from public.repayments", `delete from public.transactions where id = '${TX.meridian}'`]) {
        await expect(db.as("postgres", sql), sql).rejects.toThrow(/cannot be (changed or )?deleted/);
      }
    });
  });

  describe("reversing one recorded by mistake", () => {
    const entry = async (id: string) => (await db.as("prudent", "select * from public.repayments where id = $1", [id]))[0];

    it("adds a second entry that takes the amount back out, and leaves the original as it was", async () => {
      const id = await repay("5000000.25");
      const before = await entry(id);
      const reversal = await reverse(db, id, { reason: "Entered against the wrong transaction" });
      expect(await entry(id)).toEqual(before);
      expect(await entry(reversal)).toMatchObject({
        transaction_id: TX.alpha, amount: "-5000000.25", currency: "NGN", reverses_id: id,
        reason: "Entered against the wrong transaction", recorded_by: USERS.prudent,
      });
      expect(await outstanding()).toBe(80_000_000);
    });
    it("is audited as a reversal, with who, why and which repayment", async () => {
      const id = await repay(5);
      const reversal = await reverse(db, id);
      expect(await db.as("prudent", "select action, actor_id, metadata ->> 'reason' reason, metadata ->> 'reverses_id' original from public.audit_log where entity_id = $1", [reversal]))
        .toEqual([{ action: "repayments.reversed", actor_id: USERS.prudent, reason: "Entered twice", original: id }]);
    });
    it("happens once, whoever asks and however often", async () => {
      const id = await repay(5);
      const key = randomUUID();
      const first = await reverse(db, id, { key });
      expect(await reverse(db, id, { key })).toBe(first); // the same form, sent again
      await expect(reverse(db, id)).rejects.toMatchObject({ code: "23505", message: "this repayment has already been reversed" });
      await expect(reverse(db, id, { key, reason: "Something else" })).rejects.toMatchObject({ code: "23505" });
      expect(await outstanding()).toBe(80_000_000);
    });
    it("frees the amount to be recorded again, correctly, and never lets more back in than was deployed", async () => {
      const id = await repay(80_000_000);
      await expect(repay("0.01")).rejects.toThrow(/exceed the outstanding/);
      await reverse(db, id);
      await repay(8_000_000);
      expect(await outstanding()).toBe(72_000_000);
      const [{ id: seeded }] = await db.as<{ id: string }>("prudent", "select id from public.repayments where transaction_id = $1 and amount = 20000000", [TX.alpha]);
      await reverse(db, seeded);
      expect(await outstanding()).toBe(92_000_000);
    });
    it("cannot itself be reversed, and needs a reason, a key and a real repayment", async () => {
      const id = await repay(5);
      for (const reason of [null, "", " \n "]) await expect(reverse(db, id, { reason })).rejects.toThrow(/needs a reason/);
      await expect(reverse(db, id, { key: null })).rejects.toThrow(/idempotency key is required/);
      await expect(reverse(db, randomUUID())).rejects.toThrow(/repayment not found/);
      await expect(reverse(db, await reverse(db, id))).rejects.toThrow(/cannot be reversed/);
    });
    it("is refused to every other role, whether or not the repayment exists", async () => {
      const id = await repay(5);
      for (const who of ["investorA", "investorB", "alpha", "noProfile"] as const) {
        for (const target of [id, randomUUID()]) await expect(reverse(db, target, { who })).rejects.toThrow(/^only prudent may perform this action$/);
      }
      expect(await outstanding()).toBe(79_999_995);
    });
    it("is shown, with its reason, to the people on the transaction and nobody else", async () => {
      const reversal = await reverse(db, await repay(5));
      for (const [who, count] of [["investorA", 1], ["alpha", 1], ["investorB", 0]] as const) {
        expect(await db.as(who, "select reason from public.repayments where id = $1", [reversal]), who).toHaveLength(count);
      }
    });
    it("is saved with its audit entry or not at all", async () => {
      const id = await repay(5);
      await db.as("postgres", "create function pg_temp.fail() returns trigger language plpgsql as $$ begin raise exception 'simulated failure'; end $$");
      await db.as("postgres", "create trigger zz_fail before insert on public.audit_log for each row execute function pg_temp.fail()");
      await expect(reverse(db, id)).rejects.toThrow(/simulated failure/);
      expect(await outstanding()).toBe(79_999_995);
    });

    describe("on the table itself, for the database owner too", () => {
      const insert = (amount: string, reverses: string | null, reason: string | null, tx = TX.alpha) =>
        db.as("postgres", "insert into public.repayments (transaction_id, amount, reverses_id, reason, idempotency_key) values ($1, $2, $3, $4, gen_random_uuid())", [tx, amount, reverses, reason]);

      it("takes back the whole of one repayment on the same transaction, once", async () => {
        const id = await repay(5);
        for (const amount of ["-4", "-5.01"]) await expect(insert(amount, id, "x"), amount).rejects.toThrow(/whole of one repayment/);
        await expect(insert("-5", id, "x", TX.meridian)).rejects.toThrow(/reversal_on_same_tx/);
        await insert("-5", id, "x");
        await expect(insert("-5", id, "x")).rejects.toThrow(/uq_reversed_once/);
        const [{ id: reversal }] = await db.as<{ id: string }>("postgres", "select id from public.repayments where reverses_id = $1", [id]);
        await expect(insert("5", reversal, "x")).rejects.toThrow(/repayment_or_reversal/);
      });
      it("is the only kind of negative entry, and always says why", async () => {
        const id = await repay(5);
        const bad: [string, string | null, string | null][] =
          [["-5", null, null], ["-5", null, "x"], ["0", null, null], ["5", null, "x"], ["-5", id, null], ["-5", id, "  "], ["5", id, "x"]];
        for (const row of bad) await expect(insert(...row), String(row)).rejects.toThrow(/repayment_or_reversal/);
      });
      it("is as permanent as the repayment it reverses", async () => {
        const reversal = await reverse(db, await repay(5));
        for (const sql of ["update public.repayments set reason = 'y' where id = $1", "delete from public.repayments where id = $1"]) {
          await expect(db.as("postgres", sql, [reversal]), sql).rejects.toThrow(/cannot be changed or deleted/);
        }
      });
    });
  });

  it("is saved with its audit entry or not at all", async () => {
    await db.as("postgres", "create function pg_temp.fail() returns trigger language plpgsql as $$ begin raise exception 'simulated failure'; end $$");
    await db.as("postgres", "create trigger zz_fail before insert on public.audit_log for each row execute function pg_temp.fail()");
    await expect(repay(5_000_000)).rejects.toThrow(/simulated failure/);
    expect(await outstanding()).toBe(80_000_000);
    await db.as("postgres", "drop trigger zz_fail on public.audit_log");
    const id = await repay(5_000_000);
    expect(await db.as("prudent", "select action, actor_id, metadata ->> 'amount' amount from public.audit_log where entity_id = $1", [id]))
      .toEqual([{ action: "repayments.created", actor_id: USERS.prudent, amount: "5000000.00" }]);
  });

  it("is a different measurement from procurement: neither one moves the other", async () => {
    const alerts = () => db.as("investorA", "select * from public.risk_alerts order by created_at");
    const before = await alerts();
    await repay(80_000_000);
    expect(await alerts()).toEqual(before); // paid back in full, and still 20 MT short
    await publishVolume(db, 0);
    expect(await outstanding()).toBe(0); // nothing procured, and still nothing owed
  });

  it("works out the same exposure as calculations.ts, whatever the amounts", async () => {
    const paid: { amount: number }[] = [{ amount: 20_000_000 }];
    for (const amount of [0.01, 0.1, 0.2, 1234.56, 999_999.99, 33_333_333.33, 0.07]) {
      await repay(String(amount));
      paid.push({ amount });
      const rows = await db.as<{ o: number }>("investorA", "select public.outstanding_principal(t)::float8 o from public.transactions t where id = $1", [TX.alpha]);
      expect(rows).toEqual([{ o: outstandingExposure(100_000_000, paid) }]);
    }
    const entries = await db.as<{ id: string; amount: string }>("investorA", "select id, amount from public.repayments where transaction_id = $1", [TX.alpha]);
    for (const { id, amount } of entries) {
      await reverse(db, id);
      paid.push({ amount: -Number(amount) });
      const rows = await db.as<{ o: number }>("investorA", "select public.outstanding_principal(t)::float8 o from public.transactions t where id = $1", [TX.alpha]);
      expect(rows).toEqual([{ o: outstandingExposure(100_000_000, paid) }]);
    }
    expect(await outstanding()).toBe(100_000_000);
    expect(await db.as("investorB", "select public.outstanding_principal(t) from public.transactions t where id = $1", [TX.alpha])).toEqual([]);
  });

  it("Prudent cannot bypass the function or alter history", async () => {
    for (const sql of [
      `insert into public.repayments (transaction_id, amount, idempotency_key) values ('${TX.alpha}', 999000000, gen_random_uuid())`,
      "update public.repayments set amount = 1",
      "delete from public.repayments",
    ]) await expect(db.as("prudent", sql), sql).rejects.toThrow(/permission denied/);
  });
  it("other roles are refused identically whatever they send, so balances cannot be probed", async () => {
    for (const who of ["investorA", "investorB", "alpha", "noProfile"] as const) {
      for (const amount of [1, 999_000_000]) {
        await expect(repay(amount, { who })).rejects.toThrow(/^only prudent may perform this action$/);
      }
    }
  });
});
