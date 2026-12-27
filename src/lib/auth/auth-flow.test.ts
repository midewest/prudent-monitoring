// Next's server sets up its globals with this. It has to come before anything else from Next.
import "next/dist/server/node-environment-baseline";
import { readdirSync, readFileSync } from "node:fs";
import { unstable_doesMiddlewareMatch as proxyRunsOn } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeUsers, startFakeSupabase } from "@/test/fake-supabase";

/**
 * Runs the real proxy, access checks and actions with the real Supabase client. Only Next's request
 * plumbing is replaced: `Browser` below holds the cookies and follows the same steps Next does.
 */
type Cookie = { name: string; value: string };
const next = vi.hoisted(() => ({ cookies: null as unknown }));
vi.mock("next/headers", () => ({ cookies: async () => next.cookies }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw Object.assign(new Error("redirect"), { to }); } }));

let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let app: {
  proxy: typeof import("@/proxy"); access: typeof import("./access"); actions: typeof import("./actions");
  signOut: typeof import("@/app/auth/sign-out/route");
};
beforeAll(async () => {
  supabase = await startFakeSupabase(fakeUsers);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fake-publishable-key");
  app = {
    proxy: await import("@/proxy"), access: await import("./access"), actions: await import("./actions"),
    signOut: await import("@/app/auth/sign-out/route"),
  };
});
afterAll(() => supabase.close());
beforeEach(() => {
  Object.assign(supabase.state, { tokenLife: 3600, down: false, profilesDown: false, rateLimited: false });
});

const followRedirect = (error: unknown) => {
  if (error instanceof Error && "to" in error) return { redirectedTo: String(error.to) };
  throw error;
};

class Browser {
  jar = new Map<string, string>();
  setCookies: { name: string; value: string; httpOnly?: boolean; sameSite?: unknown; maxAge?: number }[] = [];

  private store(cookie: (typeof this.setCookies)[number]) {
    this.setCookies.push(cookie);
    if (cookie.maxAge === 0) this.jar.delete(cookie.name);
    else this.jar.set(cookie.name, cookie.value);
  }
  private all = (): Cookie[] => [...this.jar].map(([name, value]) => ({ name, value }));

  async request(path: string, method = "GET") {
    const headers = { cookie: this.all().map((c) => `${c.name}=${c.value}`).join("; ") };
    const response = await app.proxy.proxy(new NextRequest(`https://app.test${path}`, { method, headers }));
    for (const cookie of response.cookies.getAll()) this.store(cookie);
    return response;
  }

  /** Opens a page that calls requireRole(role), as the real one does. */
  async open(path: string, role: "prudent" | "investor" | "investee") {
    const response = await this.request(path);
    const location = response.headers.get("location");
    if (location) return { redirectedTo: location.replace("https://app.test", ""), by: "proxy" };
    // Pages see the cookies the proxy passed on, and cannot write any.
    const forwarded = response.headers.get("x-middleware-request-cookie") ?? "";
    const seen = forwarded.split("; ").filter(Boolean).map((c) => ({ name: c.split("=")[0], value: c.slice(c.indexOf("=") + 1) }));
    next.cookies = { getAll: () => seen, set: () => { throw new Error("pages cannot set cookies"); } };
    try {
      return { viewer: await app.access.requireRole(role) };
    } catch (error) {
      return { ...followRedirect(error), by: "page" };
    }
  }

  private async act<T>(action: () => Promise<T>) {
    next.cookies = {
      getAll: this.all,
      set: (name: string, value: string, options: object) => this.store({ name, value, ...options }),
    };
    try {
      return await action();
    } catch (error) {
      return followRedirect(error);
    }
  }
  signOut = () => this.act(async () => {
    const response = await app.signOut.POST();
    return { status: response.status, redirectedTo: response.headers.get("location") };
  });
  signIn(name: string, password = fakeUsers.find((u) => u.email === `${name}@demo.test`)?.password ?? "none") {
    const form = new FormData();
    form.set("email", `${name}@demo.test`);
    form.set("password", password);
    return this.act(() => app.actions.signIn(null, form));
  }
}

const signedIn = async (name: string) => {
  const browser = new Browser();
  await browser.signIn(name);
  expect(browser.jar.size).toBeGreaterThan(0);
  return browser;
};
const areas = [["/prudent", "prudent"], ["/investor", "investor"], ["/investee", "investee"]] as const;

describe("signed out", () => {
  it.each([...areas.map(([path]) => path), "/", "/no-access", "/prudent/reports/1", "/not-built-yet"])(
    "%s goes to the login page, before any page code runs",
    async (path) => {
      const response = await new Browser().request(path);
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("https://app.test/login");
    },
  );

  it("leaves the login page open", async () => {
    expect((await new Browser().request("/login")).headers.get("location")).toBeNull();
  });

  it("is refused by the page itself, even if the proxy is skipped", async () => {
    next.cookies = { getAll: () => [] };
    await expect(app.access.requireRole("prudent")).rejects.toMatchObject({ to: "/login" });
  });

  it("rejects a forged session cookie", async () => {
    const browser = await signedIn("investora");
    const [name, value] = [...browser.jar][0];
    const session = JSON.parse(Buffer.from(value.replace("base64-", ""), "base64url").toString());
    const [header, payload, signature] = session.access_token.split(".");
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    claims.sub = fakeUsers[0].id; // the Prudent admin
    session.access_token = [header, Buffer.from(JSON.stringify(claims)).toString("base64url"), signature].join(".");
    browser.jar.set(name, `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`);
    expect(await browser.open("/prudent", "prudent")).toMatchObject({ redirectedTo: "/login?ended=1", by: "proxy" });
  });

  it("covers every page but not build assets", () => {
    const runs = (url: string) => proxyRunsOn({ config: app.proxy.config, nextConfig: {}, url });
    for (const url of ["/", "/login", "/prudent", "/prudent/reports/1", "/api/x"]) expect(runs(url), url).toBe(true);
    for (const url of ["/_next/static/a.js", "/favicon.ico", "/logo.svg"]) expect(runs(url), url).toBe(false);
  });
});

describe.each([["prudent", "/prudent"], ["investora", "/investor"], ["alpha", "/investee"]])("%s", (name, home) => {
  it(`lands on ${home} after signing in`, async () => {
    expect(await new Browser().signIn(name)).toEqual({ redirectedTo: home });
  });

  it("opens only their own area", async () => {
    const browser = await signedIn(name);
    for (const [path, role] of areas) {
      const result = await browser.open(path, role);
      if (path === home) expect(result).toMatchObject({ viewer: { role } });
      else expect(result).toEqual({ redirectedTo: home, by: "page" });
    }
  });
});

describe("signing in", () => {
  const same = "That email and password don't match. Please try again.";
  it("gives the same answer for a wrong password and an unknown email", async () => {
    const browser = new Browser();
    expect(await browser.signIn("prudent", "wrong")).toEqual({ error: same, email: "prudent@demo.test" });
    expect(await browser.signIn("nobody", "wrong")).toEqual({ error: same, email: "nobody@demo.test" });
    expect(browser.jar.size).toBe(0);
  });

  it("checks the form before calling Supabase", async () => {
    supabase.state.calls = [];
    expect(await new Browser().signIn("not an email ")).toMatchObject({ error: expect.stringContaining("valid email") });
    expect(await new Browser().signIn("prudent", "")).toMatchObject({ error: expect.stringContaining("valid email") });
    expect(supabase.state.calls).toEqual([]);
  });

  it("explains rate limits and outages without signing in", async () => {
    supabase.state.rateLimited = true;
    expect(await new Browser().signIn("prudent")).toMatchObject({ error: expect.stringContaining("Too many attempts") });
    supabase.state.rateLimited = false;
    supabase.state.profilesDown = true;
    const browser = new Browser();
    expect(await browser.signIn("prudent")).toMatchObject({ error: expect.stringContaining("just now") });
    expect(browser.jar.size).toBe(0);
  });

  it("hides the session from scripts in the page", async () => {
    const browser = await signedIn("prudent");
    for (const cookie of browser.setCookies) expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax" });
  });
});

describe("staying signed in", () => {
  const EXPIRED = -10; // seconds of life left in the access token
  it("keeps the session across page loads without renewing it each time", async () => {
    const browser = await signedIn("investora");
    supabase.state.calls = [];
    for (let i = 0; i < 3; i++) expect(await browser.open("/investor", "investor")).toHaveProperty("viewer");
    expect(supabase.state.calls.filter((c) => c.includes("/token"))).toEqual([]);
  });

  it("renews an expired session, for the page being opened and for the browser", async () => {
    supabase.state.tokenLife = EXPIRED;
    const browser = await signedIn("investora");
    const before = [...browser.jar.values()].join();
    supabase.state.tokenLife = 3600;
    expect(await browser.open("/investor", "investor")).toHaveProperty("viewer");
    expect([...browser.jar.values()].join()).not.toBe(before);
    // The renewed session is the one in use: the next page load needs no further renewal.
    supabase.state.calls = [];
    expect(await browser.open("/investor", "investor")).toHaveProperty("viewer");
    expect(supabase.state.calls.filter((c) => c.includes("/token"))).toEqual([]);
  });

  it("tells shared caches not to store a renewed session", async () => {
    supabase.state.tokenLife = EXPIRED;
    const browser = await signedIn("investora");
    expect((await browser.request("/investor")).headers.get("cache-control")).toContain("no-store");
  });

  it("sends a session that cannot be renewed to the login page and deletes it", async () => {
    supabase.state.tokenLife = EXPIRED;
    const browser = await signedIn("investora");
    supabase.sessions.clear();
    expect(await browser.open("/investor", "investor")).toEqual({ redirectedTo: "/login?ended=1", by: "proxy" });
    expect(browser.jar.size).toBe(0);
  });

  it("refuses a session ended elsewhere, even though its token still looks valid", async () => {
    const browser = await signedIn("prudent");
    supabase.sessions.clear();
    expect(await browser.open("/prudent", "prudent")).toEqual({ redirectedTo: "/login?ended=1", by: "page" });
    // and the login page does not bounce them back
    expect((await browser.request("/login?ended=1")).headers.get("location")).toBeNull();
  });

  it("shows an error during an outage instead of signing the user out", async () => {
    const browser = await signedIn("prudent");
    supabase.state.down = true;
    await expect(browser.open("/prudent", "prudent")).rejects.toThrow("Could not check the session");
    supabase.state.down = false;
    expect(await browser.open("/prudent", "prudent")).toHaveProperty("viewer");
  });

  it("leaves Server Action requests to check access themselves", async () => {
    const response = await new Browser().request("/prudent", "POST");
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("signing out", () => {
  it("ends the session here and at Supabase", async () => {
    const browser = await signedIn("prudent");
    const copy = new Browser();
    copy.jar = new Map(browser.jar);
    expect(await browser.signOut()).toEqual({ status: 303, redirectedTo: "/login" });
    expect(browser.jar.size).toBe(0);
    expect(await browser.open("/prudent", "prudent")).toEqual({ redirectedTo: "/login", by: "proxy" });
    // A copy of the old cookies is no use either.
    expect(await copy.open("/prudent", "prudent")).toEqual({ redirectedTo: "/login?ended=1", by: "page" });
  });

  it("leaves other devices on the same account signed in", async () => {
    const [here, elsewhere] = [await signedIn("prudent"), await signedIn("prudent")];
    await here.signOut();
    expect(await elsewhere.open("/prudent", "prudent")).toHaveProperty("viewer");
  });

  it("still signs out of this browser when Supabase cannot be reached", async () => {
    const browser = await signedIn("prudent");
    supabase.state.down = true;
    expect(await browser.signOut()).toEqual({ status: 303, redirectedTo: "/login" });
    expect(browser.jar.size).toBe(0);
  });

  it("is harmless when already signed out", async () => {
    expect(await new Browser().signOut()).toEqual({ status: 303, redirectedTo: "/login" });
  });
});

describe("missing and invalid profiles", () => {
  it.each(["noprofile", "norole", "noorg", "wrongorg"])("%s cannot sign in", async (name) => {
    const browser = new Browser();
    expect(await browser.signIn(name)).toMatchObject({ error: expect.stringContaining("isn't set up yet") });
    expect(browser.jar.size).toBe(0);
  });

  it("stops a signed-in user whose profile is removed, in every area", async () => {
    const user = fakeUsers.find((u) => u.email === "alpha@demo.test")!;
    const browser = await signedIn("alpha");
    const { profile } = user;
    user.profile = null;
    try {
      for (const [path, role] of areas) {
        expect(await browser.open(path, role)).toEqual({ redirectedTo: "/no-access", by: "page" });
      }
    } finally {
      user.profile = profile;
    }
  });

  it("does not mistake a database error for a missing profile", async () => {
    const browser = await signedIn("prudent");
    supabase.state.profilesDown = true;
    await expect(browser.open("/prudent", "prudent")).rejects.toThrow("Could not load the profile");
  });
});

describe("the service-role key", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).map((f) => f.replaceAll("\\", "/")).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|^test\//.test(f));
  const code = (file: string) => readFileSync(`src/${file}`, "utf8");
  const WRITER = "lib/supabase/price-writer.ts";

  it("is read in one file, which a browser bundle can't include", () => {
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((file) => /SERVICE_ROLE|sb_secret_/.test(code(file)))).toEqual([WRITER]);
    // Next fails the build if a file that starts like this is reached from the browser's code.
    expect(code(WRITER)).toMatch(/^import "server-only";/);
  });
  it("is used only by the price actions, and its client is never handed out", () => {
    expect(files.filter((file) => /price-writer"/.test(code(file)))).toEqual(["lib/prices/actions.ts"]);
    expect([...code(WRITER).matchAll(/^export .*?(\w+)(?: =|\(| = \{)/gm)].map(([, name]) => name)).toEqual(["canSavePrices", "Saved", "recordPriceUpdate", "recordRates", "recordPriceReview", "recordPriceWithdrawal"]);
    // Nothing but the four audited functions.
    expect([...code(WRITER).matchAll(/serviceClient\(\)\.(\w+)\("(\w+)"/g)].map(([, how, what]) => `${how} ${what}`)).toEqual(["rpc record_price_update", "rpc record_exchange_rates", "rpc review_price", "rpc set_price_withdrawn"]);
  });
});
