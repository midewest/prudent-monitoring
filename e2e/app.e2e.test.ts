import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Signs in to a running copy of the app as the real demo users, over HTTP. Nothing is mocked.
 *
 *   npm run build && npm start        then, in another terminal:   npm run test:e2e
 *   To test a deployment, set APP_URL to its address first.
 *
 * Reads SEED_PASSWORD from .env.local. Changes no data.
 */
process.loadEnvFile(".env.local");
const APP = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const password = process.env.SEED_PASSWORD;
if (!password) throw new Error("SEED_PASSWORD is missing from .env.local.");

const unescape = (text: string) =>
  text.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const attribute = (tag: string, name: string) => unescape(tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? "");

class Browser {
  jar = new Map<string, string>();
  setCookies: string[] = [];

  async fetch(path: string, init: RequestInit = {}) {
    const cookie = [...this.jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(APP + path, { ...init, redirect: "manual", headers: { cookie, origin: APP } });
    for (const line of response.headers.getSetCookie()) {
      this.setCookies.push(line);
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/)!;
      if (/max-age=0(;|$)/i.test(line) || value === "") this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const html = (await response.text()).replaceAll("<!-- -->", ""); // React's markers between pieces of text
    // A redirect decided while the page streams arrives as a meta tag, because the status has gone.
    const meta = html.match(/<meta id="__next-page-redirect"[^>]*url=([^"]+)"/)?.[1];
    const to = response.headers.get("location")?.replace(APP, "") ?? (meta && unescape(meta));
    return { status: response.status, to, html };
  }

  /** Fills in and submits a page's form, as a browser without JavaScript would. */
  async submit(path: string, fields: Record<string, string> = {}) {
    return this.send(path, (await this.fetch(path)).html, fields);
  }
  /** Submits a form from a page's HTML: the first one that has all these fields. */
  async send(path: string, html: string, fields: Record<string, string> = {}) {
    const form = html.match(/<form[\s\S]*?<\/form>/g)?.find((f) => Object.keys(fields).every((name) => f.includes(` name="${name}"`)));
    if (!form) throw new Error(`No such form on ${path}`);
    const body = new FormData();
    for (const [tag] of form.matchAll(/<input type="hidden"[^>]*>/g)) body.append(attribute(tag, "name"), attribute(tag, "value"));
    for (const [name, value] of Object.entries(fields)) body.append(name, value);
    const action = attribute(form.match(/<form[^>]*>/)![0], "action");
    return this.fetch(action || path, { method: "POST", body });
  }
  signIn = (user: string, secret = password!) =>
    this.submit("/login", { email: `${user}@demo.test`, password: secret });
  /** Takes up the session this run shares for a user. Supabase limits sign-ins, so only the sign-in tests make their own. */
  async open(user: string) {
    this.jar = new Map((await shared(sessions, user, async () => {
      const browser = new Browser();
      expect((await browser.signIn(user)).status).toBe(303);
      return browser;
    })).jar);
  }

  /** Rewrites the stored session, to stand in for time passing or a token being withdrawn. */
  editSession(change: (session: Record<string, unknown>) => void) {
    const parts = [...this.jar].filter(([name]) => /^sb-.+-auth-token(\.\d+)?$/.test(name)).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
    const session = JSON.parse(Buffer.from(parts.map(([, v]) => v).join("").replace("base64-", ""), "base64url").toString());
    change(session);
    for (const [name] of parts) this.jar.delete(name);
    const encoded = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
    const name = parts[0][0].replace(/\.\d+$/, "");
    if (encoded.length <= 3180) this.jar.set(name, encoded);
    else for (let i = 0; i * 3180 < encoded.length; i++) this.jar.set(`${name}.${i}`, encoded.slice(i * 3180, (i + 1) * 3180));
  }
  copy() {
    const other = new Browser();
    other.jar = new Map(this.jar);
    return other;
  }
}

const shared = <T>(store: Map<string, Promise<T>>, user: string, start: () => Promise<T>) => {
  if (!store.has(user)) store.set(user, start());
  return store.get(user)!;
};
const sessions = new Map<string, Promise<Browser>>();
const clients = new Map<string, Promise<SupabaseClient>>();
afterAll(async () => {
  await Promise.allSettled([
    ...[...sessions].map(async ([user, browser]) => (await browser).submit(user === "alpha" ? "/investee" : user === "prudent" ? "/prudent" : "/investor")),
    ...[...clients.values()].map(async (client) => (await client).auth.signOut({ scope: "local" })),
  ]);
});

const areas = { "/prudent": "Portfolio overview", "/investor": "Your portfolio", "/investee": "Your transactions" };

describe.concurrent("signed out", () => {
  it.each(["/", "/no-access", "/not-built-yet", ...Object.keys(areas)])("%s redirects to the login page", async (path) => {
    expect(await new Browser().fetch(path)).toMatchObject({ status: 307, to: "/login" });
  });

  it("refuses a wrong password without saying which part was wrong", async () => {
    const browser = new Browser();
    const [wrong, unknown] = await Promise.all([browser.signIn("prudent", "not-the-password"), new Browser().signIn("nobody", "not-the-password")]);
    for (const page of [wrong, unknown]) expect(unescape(page.html)).toContain("That email and password don't match");
    expect(browser.jar.size).toBe(0);
  });

  it("sends no secret key to the browser", async () => {
    const { html } = await new Browser().fetch("/login");
    const scripts = [...new Set(html.match(/\/_next\/static\/[^"'\\ ]+\.js/g))];
    expect(scripts.length).toBeGreaterThan(0);
    for (const code of [html, ...(await Promise.all(scripts.map(async (s) => (await fetch(APP + s)).text())))]) {
      expect(code).not.toMatch(/sb_secret_|service_role|SERVICE_ROLE/);
    }
  });
});

describe.concurrent.each([
  ["prudent", "/prudent", "Prudent Admin"],
  ["investora", "/investor", "Investor A"],
  ["investorb", "/investor", "Investor B"],
  ["alpha", "/investee", "Alpha Commodities"],
])("%s", (user, home, name) => {
  it("signs in, stays signed in, is kept to their own area, and signs out", async () => {
    const browser = new Browser();
    expect(await browser.signIn(user)).toMatchObject({ status: 303, to: home });
    for (const line of browser.setCookies) {
      expect(line).toMatch(/HttpOnly/i);
      if (APP.startsWith("https:")) expect(line).toMatch(/Secure/i);
    }

    // Later page loads, with nothing but the cookie.
    for (let visit = 0; visit < 2; visit++) {
      const page = await browser.fetch(home);
      expect(page).toMatchObject({ status: 200, to: undefined });
      expect(page.html).toContain(`<strong>${name}</strong>`);
      expect(page.html).toContain(areas[home as keyof typeof areas]);
    }
    expect((await browser.fetch("/")).to).toBe(home);
    expect((await browser.fetch("/login")).to).toBe(home);
    for (const [path, heading] of Object.entries(areas).filter(([path]) => path !== home)) {
      const page = await browser.fetch(path);
      expect(page.to).toBe(home);
      expect(page.html).not.toContain(`${heading}</h1>`); // the tab title may name the page; the page itself must not show
    }

    const stolen = browser.copy();
    expect(await browser.submit(home)).toMatchObject({ status: 303, to: "/login" });
    expect(browser.jar.size).toBe(0);
    expect(await browser.fetch(home)).toMatchObject({ status: 307, to: "/login" });
    // Cookies copied before signing out no longer work, although their token has not expired.
    const replay = await stolen.fetch(home);
    expect(replay.to).toBe("/login?ended=1");
    expect(replay.html).not.toContain(name);
  });
});

describe.concurrent("expired sessions", () => {
  it("are renewed without the user noticing", async () => {
    const browser = new Browser();
    await browser.signIn("prudent");
    let before: unknown;
    browser.editSession((session) => { before = session.access_token; session.expires_at = 1; });
    expect((await browser.fetch("/prudent")).html).toContain("Portfolio overview");
    let after: unknown;
    browser.editSession((session) => { after = session.access_token; });
    expect(after === before).toBe(false); // compared this way so a failure never prints a token
    expect((await browser.fetch("/prudent")).html).toContain("Portfolio overview");
    await browser.submit("/prudent");
  });

  it("go back to the login page with an explanation when they cannot be renewed", async () => {
    const browser = new Browser();
    await browser.signIn("alpha");
    const real = browser.copy();
    browser.editSession((session) => { session.expires_at = 1; session.refresh_token = "not-a-real-token"; });
    expect(await browser.fetch("/investee")).toMatchObject({ status: 307, to: "/login?ended=1" });
    expect(browser.jar.size).toBe(0);
    expect((await browser.fetch("/login?ended=1")).html).toContain("Your session has ended");
    await real.submit("/investee");
  });
});

const ALPHA = "/prudent/transactions/a0000000-0000-0000-0000-000000000001";
/** Straight to Supabase as a demo user, without going through the app. */
const direct = (user: string) => shared(clients, user, async () => {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email: `${user}@demo.test`, password: password! });
  if (error) throw error;
  return client;
});

describe.concurrent("the Prudent portal", () => {
  const naira = (kobo: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", trailingZeroDisplay: "stripIfInteger" }).format(kobo / 100);
  it("shows totals that match the stored records, read separately", async () => {
    const browser = new Browser();
    const [supabase] = await Promise.all([direct("prudent"), browser.open("prudent")]);
    const [deployed, repaid, { html }] = await Promise.all([
      supabase.from("transactions").select("capital_deployed"), supabase.from("repayments").select("amount"), browser.fetch("/prudent"),
    ]);
    const kobo = (amounts: number[]) => amounts.reduce((total, amount) => total + Math.round(amount * 100), 0);
    const [out, back] = [kobo(deployed.data!.map((t) => t.capital_deployed)), kobo(repaid.data!.map((r) => r.amount))];
    expect(deployed.data!.length).toBeGreaterThanOrEqual(3);
    const figure = (label: string) => html.match(new RegExp(`${label}</dt><dd[^>]*>([^<]+)`))?.[1];
    expect([figure("Capital deployed"), figure("Repaid"), figure("Outstanding exposure")]).toEqual([naira(out), naira(back), naira(out - back)]);

    const detail = await browser.fetch(ALPHA);
    expect(detail.html).toContain("Alpha Commodities");
    expect(detail.html).toContain("Sesame, financed by");
    expect((await browser.fetch(`/prudent/transactions/${randomUUID()}`)).html).toContain("Transaction not found");
  });

  it.each([["investora", "/investor"], ["alpha", "/investee"]])("shows %s nothing and refuses their form", async (user, home) => {
    const [prudent, other] = [new Browser(), new Browser()];
    await Promise.all([prudent.open("prudent"), other.open(user)]);
    for (const path of ["/prudent/transactions/new", ALPHA]) {
      const page = await other.fetch(path);
      expect(page.to).toBe(home);
      expect(page.html).not.toMatch(/<h1|Capital deployed|Outstanding exposure|Investor B/);
    }
    // Prudent's own form, sent by someone else. The amount is invalid, so nothing could be saved
    // even if the check failed, and Prudent sending the same gets the form back instead.
    const { html } = await prudent.fetch("/prudent/transactions/new");
    const wrong = { investee: "", investor: "", commodity: "", capital: "0", expected: "", unit: "MT", threshold: "10" };
    expect((await other.send("/prudent/transactions/new", html, wrong)).to).toBe(home);
    const own = await prudent.send("/prudent/transactions/new", html, wrong);
    expect(own.to).toBeUndefined();
    expect(own.html).toContain("Enter an amount above zero");
  });

  it("is backed by the real database's own rules", async () => {
    // The columns the app writes, with a currency the table refuses, so no row can be created.
    const row = {
      id: randomUUID(), investee_org_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", investor_org_id: "11111111-1111-1111-1111-111111111111",
      commodity: "Test", capital_deployed: "1.00", expected_volume: "1.5", unit: "MT", deviation_threshold_pct: "10", currency: "USD",
    };
    const [prudent, investor] = await Promise.all([direct("prudent"), direct("investora")]);
    const [allowed, refused] = await Promise.all([prudent.from("transactions").insert(row), investor.from("transactions").insert(row)]);
    expect(allowed.error?.code).toBe("23514"); // past every permission check, stopped only by the currency rule
    expect(refused.error?.code).toBe("42501"); // stopped by row-level security
    expect((await prudent.from("transactions").select("id").eq("id", row.id)).data).toEqual([]);
  });
});

/** Every write below is one that must be refused, aimed at a report that does not exist. */
describe.concurrent("monitoring reports and evidence", () => {
  const alphaId = ALPHA.split("/").pop()!;
  const published = async (client: Awaited<ReturnType<typeof direct>>) => {
    const { data, error } = await client.from("transactions").select("actual_volume, verified_report_id").eq("id", alphaId).single();
    if (error) throw error;
    return data as { actual_volume: number; verified_report_id: string };
  };

  it("shows Prudent the published report behind the verified volume, and no way to change it", async () => {
    const browser = new Browser();
    const [supabase] = await Promise.all([direct("prudent"), browser.open("prudent")]);
    const { actual_volume, verified_report_id } = await published(supabase);
    const path = `/prudent/reports/${verified_report_id}`;
    const [transaction, report, edit, missing] = await Promise.all([ALPHA, path, `${path}/edit`, `/prudent/reports/${randomUUID()}`].map((p) => browser.fetch(p)));
    expect(transaction.html).toContain(`href="${path}"`);
    expect(transaction.html).toContain("Current verified volume");
    expect(report.html).toContain("From this report");
    expect(report.html).toContain(`${actual_volume} MT`);
    expect(report.html).not.toMatch(/Verify report|Publish report|Edit draft|type="file"/);
    expect(edit.to).toBe(path);
    expect(missing.html).toContain("Report not found");
  });

  it.each([["investora", "/investor"], ["alpha", "/investee"]])("keeps %s out of the report pages and refuses their form", async (user, home) => {
    const [prudent, other] = [new Browser(), new Browser()];
    const [supabase] = await Promise.all([direct(user), prudent.open("prudent"), other.open(user)]);
    const { verified_report_id } = await published(supabase);
    const form = `${ALPHA}/reports/new`;
    for (const path of [form, `/prudent/reports/${verified_report_id}`, `/prudent/reports/${verified_report_id}/edit`]) {
      const page = await other.fetch(path);
      expect(page.to).toBe(home);
      expect(page.html).not.toMatch(/<h1|Reported volume|Sign-off|Warehouse/);
    }
    // No summary, so nothing could be saved even if the role check failed.
    const { html } = await prudent.fetch(form);
    const wrong = { summary: "", volume: "", findings: "" };
    expect((await other.send(form, html, wrong)).to).toBe(home);
    const own = await prudent.send(form, html, wrong);
    expect(own.to).toBeUndefined();
    expect(own.html).toContain("Enter a short summary");
  });

  it("opens evidence only for signed-in users, and says the same about every file they can't have", async () => {
    const path = `/evidence/${randomUUID()}`;
    expect(await new Browser().fetch(path)).toMatchObject({ status: 307, to: "/login" });
    const browser = new Browser();
    await browser.open("investora");
    for (const address of [path, "/evidence/not-an-id"]) {
      const page = await browser.fetch(address);
      expect(page).toMatchObject({ status: 404, to: undefined });
      expect(page.html).toContain("or you don't have access to it");
    }
  });

  it("leaves signing off to Prudent, through the database's own functions", async () => {
    const [prudent, investor] = await Promise.all([direct("prudent"), direct("investora")]);
    const seen = { p_report_id: randomUUID(), p_seen_updated_at: new Date().toISOString() };
    const wrong = { verify_report: "report not found or not a draft", publish_report: "report not found or not verified" };
    for (const [step, reason] of Object.entries(wrong)) {
      const [own, refused, old] = await Promise.all([prudent.rpc(step, seen), investor.rpc(step, seen), prudent.rpc(step, { p_report_id: seen.p_report_id })]);
      expect(own.error).toMatchObject({ code: "P0001", message: reason }); // past the role check, and nothing to act on
      expect(refused.error).toBeTruthy();
      expect(refused.error!.message).not.toBe(reason); // stopped by the role check
      expect(old.error?.code).toBe("PGRST202"); // the version that skipped the reviewer's copy is gone
    }
    // Nor can anyone write the figure or the status themselves.
    const id = randomUUID();
    for (const client of [prudent, investor]) {
      expect((await client.from("transactions").update({ actual_volume: 1 }).eq("id", id)).error?.code).toBe("42501");
      expect((await client.from("monitoring_reports").update({ status: "published" }).eq("id", id)).error?.code).toBe("42501");
    }
  });

  it("is refused by the real Storage service for the wrong person, place, type or size", async () => {
    const [prudent, investor] = await Promise.all([direct("prudent"), direct("investora")]);
    const upload = (client: typeof prudent, contentType: string, size = 100) =>
      client.storage.from("evidence").upload(`${randomUUID()}/${randomUUID()}.pdf`, new Uint8Array(size).fill(37), { contentType, upsert: false });
    const [stranger, noReport, wrongType, tooBig] = await Promise.all([
      upload(investor, "application/pdf"), upload(prudent, "application/pdf"),
      upload(prudent, "text/html"), upload(prudent, "application/pdf", 4 * 1024 * 1024 + 1),
    ]);
    expect(stranger.error?.message).toMatch(/row-level security/);
    expect(noReport.error?.message).toMatch(/row-level security/);
    expect(wrongType.error?.message).toMatch(/mime type/i);
    expect(tooBig.error?.message).toMatch(/maximum allowed size/i);
    const anyone = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/evidence/${randomUUID()}/x.pdf`);
    expect(anyone.ok).toBe(false);
  });
});

/** Every write below is one that must be refused, and names a record that does not exist. */
describe.concurrent("repayments, risk alerts and recommendations", () => {
  const alphaId = ALPHA.split("/").pop()!;

  it("shows Prudent the alert's figures, and an exposure the database agrees with", async () => {
    const browser = new Browser();
    const [supabase] = await Promise.all([direct("prudent"), browser.open("prudent")]);
    const [stored, alert, overview, transaction, repayment, terms] = await Promise.all([
      supabase.from("transactions").select("outstanding_principal").eq("id", alphaId).single<{ outstanding_principal: number }>(),
      supabase.from("risk_alerts").select("*").eq("transaction_id", alphaId).eq("kind", "shortfall").eq("status", "open").single(),
      ...["/prudent", ALPHA, `${ALPHA}/repayments/new`, `${ALPHA}/terms`].map((path) => browser.fetch(path)),
    ] as const);
    const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", trailingZeroDisplay: "stripIfInteger" }).format(stored.data!.outstanding_principal);
    expect(transaction.html).toContain(`Outstanding exposure</dt><dd`);
    expect(transaction.html).toContain(money);
    expect(repayment.html).toContain(`Up to ${money}, the outstanding principal.`);
    expect(alert.data).toMatchObject({ expected_volume: 100, actual_volume: 80, deviation_pct: 20, threshold_pct: 10, unit: "MT", is_verified: true });
    expect(unescape(transaction.html)).toContain(alert.data.detail);
    expect(transaction.html).toContain(`href="/prudent/reports/${alert.data.report_id}"`);
    expect(overview.html).toContain("Open risk alerts");
    expect(terms.html).toContain("Verified so far: 80 MT.");
  });

  it.each([["investora", "/investor"], ["alpha", "/investee"]])("keeps %s out of the forms and refuses anything sent from them", async (user, home) => {
    const [prudent, other] = [new Browser(), new Browser()];
    await Promise.all([prudent.open("prudent"), other.open(user)]);
    for (const path of [`${ALPHA}/repayments/new`, `${ALPHA}/terms`, `${ALPHA}/prices`]) {
      const page = await other.fetch(path);
      expect(page.to).toBe(home);
      expect(page.html).not.toMatch(/<h1|Amount received|Alert threshold|Agreed purchase price/);
    }
    // The values are invalid, so nothing could be saved even if the role check failed.
    const wrong = { expected: "0", threshold: "200" };
    const { html } = await prudent.fetch(`${ALPHA}/terms`);
    expect((await other.send(`${ALPHA}/terms`, html, wrong)).to).toBe(home);
    const own = await prudent.send(`${ALPHA}/terms`, html, wrong);
    expect(own.to).toBeUndefined();
    expect(own.html).toContain("Enter a percentage from 0 to 100");
  });

  it("shows the alert to the people on the transaction and to nobody else", async () => {
    const clients = await Promise.all(["investora", "alpha", "investorb"].map(direct));
    const seen = await Promise.all(clients.map((client) => client.from("risk_alerts").select("deviation_pct, threshold_pct").eq("transaction_id", alphaId).eq("kind", "shortfall")));
    expect(seen.map((answer) => answer.data)).toEqual([[{ deviation_pct: 20, threshold_pct: 10 }], [{ deviation_pct: 20, threshold_pct: 10 }], []]);
  });

  it("is written only through the database's own rules", async () => {
    const [prudent, investor] = await Promise.all([direct("prudent"), direct("investora")]);
    const nowhere = randomUUID();
    const call = { p_transaction_id: nowhere, p_amount: "1.00", p_currency: "NGN", p_idempotency_key: randomUUID() };
    const [own, refused, old] = await Promise.all([
      prudent.rpc("record_repayment", { ...call, p_seen_outstanding: "1.00" }), investor.rpc("record_repayment", { ...call, p_seen_outstanding: "1.00" }),
      prudent.rpc("record_repayment", call),
    ]);
    expect(own.error).toMatchObject({ code: "P0001", message: "transaction not found" }); // past the role check, and nothing to act on
    expect(refused.error).toBeTruthy();
    expect(refused.error!.message).not.toBe("transaction not found"); // stopped by the role check
    expect(old.error?.code).toBe("PGRST202"); // the version that ignored the balance on screen is gone

    for (const client of [prudent, investor]) {
      const attempts = await Promise.all([
        client.from("repayments").insert({ transaction_id: nowhere, amount: 1, idempotency_key: randomUUID() }),
        client.from("repayments").update({ amount: 1 }).eq("id", nowhere), client.from("repayments").delete().eq("id", nowhere),
        client.from("risk_alerts").insert({ transaction_id: nowhere, title: "x", detail: "x" }),
        client.from("risk_alerts").update({ status: "mitigated" }).eq("id", nowhere), client.from("risk_alerts").delete().eq("id", nowhere),
        client.from("recommendations").update({ text: "x" }).eq("id", nowhere), client.from("recommendations").delete().eq("id", nowhere),
      ]);
      expect(attempts.map((attempt) => attempt.error?.code)).toEqual(Array(8).fill("42501"));
    }
    const unpublished = await prudent.from("recommendations").insert({ transaction_id: nowhere, report_id: randomUUID(), text: "x" });
    expect(unpublished.error).toMatchObject({ code: "P0001", message: "a recommendation must follow from a published report" });
  });
});

/** Reads, and writes that must be refused. None of them adds to the audit log. */
describe.concurrent("history, reversals and the read-only portals", () => {
  const alphaId = ALPHA.split("/").pop()!;

  it("shows Prudent the whole audit log, in words, and nobody else any of it", async () => {
    const [browser, ...others] = [new Browser(), new Browser(), new Browser()];
    const [prudent, investor, investee] = await Promise.all([direct("prudent"), direct("investora"), direct("alpha"),
      browser.open("prudent"), others[0].open("investora"), others[1].open("alpha")]);
    const [log, trail, page, history, missing] = await Promise.all([
      prudent.from("audit_log").select("*", { count: "exact", head: true }), prudent.from("audit_trail").select("*", { count: "exact", head: true }),
      ...["/prudent/audit", `/prudent/audit?transaction=${alphaId}`, `/prudent/audit?transaction=${randomUUID()}`].map((path) => browser.fetch(path)),
    ] as const);
    expect(log.count).toBeGreaterThan(0);
    expect(trail.count).toBe(log.count);
    expect(page.html).toContain(`${log.count} entries`);
    for (const words of ["Risk alert raised", "Report published", "Repayment recorded", "Transaction created"]) expect(history.html).toContain(words);
    expect(history.html).not.toContain("Meridian");
    expect(missing.html).toContain("Page not found");

    for (const client of [investor, investee]) {
      for (const source of ["audit_log", "audit_trail"]) expect((await client.from(source).select("id")).data).toEqual([]);
    }
    for (const [i, home] of ["/investor", "/investee"].entries()) {
      const refused = await others[i].fetch("/prudent/audit");
      expect(refused.to).toBe(home);
      expect(refused.html).not.toMatch(/<h1|Risk alert raised/);
    }
    const anonymous = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    expect((await anonymous.from("audit_trail").select("id")).error?.code).toBe("42501");
  });

  it.each([["investora", "/investor"], ["alpha", "/investee"]])("shows %s their transaction and its published report, with nothing to change", async (user, area) => {
    const browser = new Browser();
    const [supabase] = await Promise.all([direct(user), browser.open(user)]);
    const [{ data: transaction }, { data: alert }] = await Promise.all([
      supabase.from("transactions").select("verified_report_id").eq("id", alphaId).single(),
      supabase.from("risk_alerts").select("detail").eq("transaction_id", alphaId).eq("kind", "shortfall").eq("status", "open").single(),
    ]);
    const [overview, detail, report] = await Promise.all([area, `${area}/transactions/${alphaId}`, `${area}/reports/${transaction!.verified_report_id}`].map((path) => browser.fetch(path)));
    expect(overview.html).toContain(`href="${area}/transactions/${alphaId}"`);
    expect(unescape(detail.html)).toContain(alert!.detail);
    for (const words of ["Repayment recorded", "Monitoring report published", "Risk alert raised"]) expect(detail.html).toContain(words);
    expect(report.html).toContain("Verified volume");
    for (const page of [overview, detail, report]) {
      expect(page).toMatchObject({ status: 200, to: undefined });
      expect(page.html).not.toMatch(/Prudent Admin|Investor B|Meridian|Record a repayment|\/reverse"|\/prudent\//);
      if (user === "alpha") expect(page.html).not.toContain("Horizon");
    }
    // An investee sees which investor has access to its records.
    if (user === "alpha") expect(detail.html).toMatch(/Who has access[\s\S]*Investor A/);
  });

  it("tells Investor B nothing about Investor A's transaction, and nobody about a record that doesn't exist", async () => {
    const browser = new Browser();
    const [prudent] = await Promise.all([direct("prudent"), browser.open("investorb")]);
    const { data } = await prudent.from("transactions").select("verified_report_id").eq("id", alphaId).single();
    for (const path of [`transactions/${alphaId}`, `reports/${data!.verified_report_id}`, `transactions/${randomUUID()}`, `reports/${randomUUID()}`, "transactions/x"]) {
      const page = await browser.fetch(`/investor/${path}`);
      expect(page.html, path).toContain("Page not found");
      expect(page.html, path).not.toMatch(/Alpha|Sesame|Warehouse/);
    }
    expect((await browser.fetch("/investor")).html).not.toMatch(/Alpha|Sesame|Horizon/);
  });

  it("refuses reversals, evidence access and clean-ups that aren't real or aren't Prudent's", async () => {
    const [prudent, investor] = await Promise.all([direct("prudent"), direct("investora")]);
    const reversal = { p_repayment_id: randomUUID(), p_reason: "Not a real repayment", p_idempotency_key: randomUUID() };
    const [own, refused] = await Promise.all([prudent, investor].map((client) => client.rpc("reverse_repayment", reversal)));
    expect(own.error).toMatchObject({ code: "P0001", message: "repayment not found" }); // past the role check, and nothing to act on
    expect(refused.error).toBeTruthy();
    expect(refused.error!.message).not.toBe("repayment not found"); // stopped by the role check

    for (const client of [prudent, investor]) {
      expect(await client.rpc("record_evidence_access", { p_evidence_id: randomUUID() })).toMatchObject({ error: null, data: false });
      expect((await client.from("audit_log").insert({ action: "x", entity_type: "x" })).error?.code).toBe("42501");
    }
    expect(await prudent.rpc("orphaned_evidence")).toMatchObject({ error: null, data: [] });
    expect((await investor.rpc("orphaned_evidence")).error).toBeTruthy();
    expect((await prudent.rpc("record_evidence_cleanup", { p_files: [] })).error).toMatchObject({ code: "P0001" });
    expect((await investor.rpc("record_evidence_cleanup", { p_files: ["x"] })).error?.message).not.toMatch(/only files/);
  });

  it("shows no reversal form for a repayment that doesn't exist, or to anyone but Prudent", async () => {
    const [prudent, investor] = [new Browser(), new Browser()];
    await Promise.all([prudent.open("prudent"), investor.open("investora")]);
    const path = `${ALPHA}/repayments/${randomUUID()}/reverse`;
    expect((await prudent.fetch(path)).html).not.toContain("<textarea");
    const refused = await investor.fetch(path);
    expect(refused.to).toBe("/investor");
    expect(refused.html).not.toMatch(/<h1|<textarea/);
  });
});

/** Reads and refusals only. Nothing here asks for an update, so this never adds a price. */
describe.concurrent("market references", () => {
  const SESAME = "Nigerian-origin sesame: EU import unit value, not a Nigerian domestic market price.";

  it("shows Prudent all four, with what they are, and simulated records kept apart", async () => {
    const browser = new Browser();
    await browser.open("prudent");
    const [page, transaction] = await Promise.all(["/prudent/prices", ALPHA].map((path) => browser.fetch(path)));
    for (const words of [SESAME, "not a Nigerian-origin price", "Lithium carbonate", "Not a Nigerian price", "Update market data", "Exchange rates", "Simulated records"]) expect(page.html).toContain(words);
    expect(transaction.html).toContain(SESAME);
  });

  it.each([["investora", "/investor"], ["alpha", "/investee"]])("shows %s their own commodity's, and none of Prudent's page", async (user, home) => {
    const browser = new Browser();
    const [supabase] = await Promise.all([direct(user), browser.open(user)]);
    const [prices, transaction] = await Promise.all(["/prudent/prices", `${home}/transactions/${ALPHA.split("/").pop()}`].map((path) => browser.fetch(path)));
    expect(prices.to).toBe(home);
    expect(prices.html).not.toMatch(/Update market data|Simulated/);
    expect(transaction.html).toContain(SESAME);
    expect(transaction.html).not.toMatch(/Update market data|Change prices|Simulated/);
    // Row-level security, not the page, is what hides the held and simulated ones.
    const { data, error } = await supabase.from("commodity_prices").select("is_simulated, is_published");
    expect(error).toBeNull();
    expect(data!.filter((row) => row.is_simulated || !row.is_published)).toEqual([]);
  });

  it("can't be written by anyone signed in, Prudent included", async () => {
    // Nobody real is named and the price is impossible, so nothing could be saved even without the permission check.
    const update = { p_actor: randomUUID(), p_source: "x", p_source_url: "x", p_published_at: null, p_observations: [], p_failure: "test" };
    const review = { p_actor: randomUUID(), p_price: randomUUID(), p_from: null, p_decision: "accepted", p_reason: "x" };
    const withdraw = { p_actor: randomUUID(), p_price: randomUUID(), p_withdraw: true, p_reason: "x" };
    const rates = { p_actor: randomUUID(), p_source: "x", p_source_url: "x", p_rates: [], p_failure: "test" };
    for (const client of await Promise.all(["prudent", "investora", "alpha"].map(direct))) {
      for (const refused of await Promise.all([client.rpc("record_price_update", update), client.rpc("review_price", review), client.rpc("set_price_withdrawn", withdraw), client.rpc("record_exchange_rates", rates)])) {
        expect(refused.error).toMatchObject({ code: "42501", message: expect.stringMatching(/^permission denied for function/) });
      }
      const row = { commodity: "Test", price: -1, currency: "EUR", unit: "MT", source: "x", observed_at: "2026-10-01T00:00:00Z" };
      expect((await client.from("commodity_prices").insert(row)).error?.code).toBe("42501");
      expect((await client.from("commodity_prices").update({ price: -1 }).eq("id", randomUUID())).error?.code).toBe("42501");
      expect((await client.from("exchange_rates").insert({ currency: "NGN", month: "2026-10-01", per_euro: -1, source: "x", source_url: "x" })).error?.code).toBe("42501");
    }
  });
});
