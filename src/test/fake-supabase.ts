import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A stand-in for the few Supabase Auth and Data API calls the app makes, so sign-in can be tested
 * without a network, including failures a real project will not produce on demand.
 */
export type FakeUser = { id: string; email: string; password: string; profile: unknown };

type Session = { id: string; userId: string; refreshToken: string };

/** Answers Data API and Storage calls. `userId` is null when nobody is signed in. A Buffer is sent as it is. */
export type DataApi = (call: {
  method: string; url: URL; headers: IncomingMessage["headers"]; body: string; bytes: Buffer; userId: string | null;
}) => Promise<{ status: number; body?: unknown; headers?: Record<string, string> }>;

export async function startFakeSupabase(users: FakeUser[], port = 0, dataApi?: DataApi) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const kid = createHash("sha256").update(String(jwk.x)).digest("hex").slice(0, 16);
  const sessions = new Map<string, Session>();
  const state = {
    /** Seconds a new access token lasts. Supabase clients renew within 90 seconds of expiry. */
    tokenLife: 3600,
    down: false,
    profilesDown: false,
    rateLimited: false,
    calls: [] as string[],
  };

  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const issue = (user: FakeUser, session: Session) => {
    session.refreshToken = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const body = `${part({ alg: "ES256", kid, typ: "JWT" })}.${part({
      sub: user.id, email: user.email, role: "authenticated", aud: "authenticated",
      session_id: session.id, iat: now, exp: now + state.tokenLife,
    })}`;
    const signature = sign("sha256", Buffer.from(body), { key: privateKey, dsaEncoding: "ieee-p1363" });
    return {
      access_token: `${body}.${signature.toString("base64url")}`,
      token_type: "bearer", expires_in: state.tokenLife, expires_at: now + state.tokenLife,
      refresh_token: session.refreshToken, user: publicUser(user),
    };
  };
  const publicUser = ({ id, email }: FakeUser) => ({ id, email, aud: "authenticated", role: "authenticated" });
  const caller = (request: IncomingMessage) => {
    const token = request.headers.authorization?.replace("Bearer ", "") ?? "";
    try {
      return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as { sub: string; session_id: string };
    } catch {
      return null;
    }
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://fake");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks), raw = bytes.toString();
    state.calls.push(`${request.method} ${url.pathname}`);
    const reply = (status: number, body?: unknown, headers?: Record<string, string>) => {
      response.writeHead(status, { "content-type": "application/json", "x-supabase-api-version": "2024-01-01", ...headers });
      response.end(body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };

    if (state.down) return reply(503, { message: "unavailable" });
    if (url.pathname === "/auth/v1/.well-known/jwks.json") {
      return reply(200, { keys: [{ ...jwk, kid, alg: "ES256", use: "sig", key_ops: ["verify"] }] });
    }
    if (url.pathname === "/auth/v1/token") {
      const body = JSON.parse(raw);
      if (state.rateLimited) return reply(429, { code: "over_request_rate_limit", message: "Too many" });
      if (url.searchParams.get("grant_type") === "password") {
        const user = users.find((u) => u.email === body.email && u.password === body.password);
        if (!user) return reply(400, { code: "invalid_credentials", message: "Invalid login credentials" });
        const session = { id: randomUUID(), userId: user.id, refreshToken: "" };
        sessions.set(session.id, session);
        return reply(200, issue(user, session));
      }
      const session = [...sessions.values()].find((s) => s.refreshToken === body.refresh_token);
      const user = users.find((u) => u.id === session?.userId);
      if (!session || !user) return reply(400, { code: "refresh_token_not_found", message: "Invalid Refresh Token" });
      return reply(200, issue(user, session));
    }
    const claims = caller(request);
    if (url.pathname === "/auth/v1/user" || url.pathname === "/auth/v1/logout") {
      const user = users.find((u) => u.id === claims?.sub);
      if (!claims || !user || !sessions.has(claims.session_id)) {
        return reply(403, { code: "session_not_found", message: "Session not found" });
      }
      if (url.pathname === "/auth/v1/user") return reply(200, publicUser(user));
      sessions.delete(claims.session_id);
      return reply(204);
    }
    if (dataApi && /^\/(rest|storage)\/v1\//.test(url.pathname)) {
      const result = await dataApi({
        method: request.method ?? "GET", url, headers: request.headers, body: raw, bytes, userId: claims?.sub ?? null,
      });
      return reply(result.status, result.body, result.headers);
    }
    if (url.pathname === "/rest/v1/profiles") {
      if (state.profilesDown) return reply(500, { code: "XX000", message: "database error" });
      // As row-level security does: only ever the caller's own row.
      const user = users.find((u) => u.id === claims?.sub && url.searchParams.get("id") === `eq.${u.id}`);
      return reply(200, user?.profile ? [user.profile] : []);
    }
    return reply(404, { message: `not faked: ${url.pathname}` });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    state,
    sessions,
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
}

const organization = (name: string, type: "investor" | "investee") => ({ id: randomUUID(), name, type });
const profile = (role: string, full_name: string | null, org: unknown = null) => (id: string) => ({ id, role, full_name, organization: org });

/** The four demo users, plus the ways a profile can be unusable. */
export const fakeUsers: FakeUser[] = (
  [
    ["prudent", profile("prudent", "Prudent Admin")],
    ["investora", profile("investor", "Investor A", organization("Investor A", "investor"))],
    ["alpha", profile("investee", "Alpha Commodities", organization("Alpha Commodities", "investee"))],
    ["noprofile", () => null],
    ["norole", profile("auditor", "Unknown Role")],
    ["noorg", profile("investor", "No Organisation")],
    ["wrongorg", profile("investor", "Wrong Organisation", organization("Alpha Commodities", "investee"))],
  ] as const
).map(([name, makeProfile]) => {
  const id = randomUUID();
  return { id, email: `${name}@demo.test`, password: randomUUID(), profile: makeProfile(id) };
});
