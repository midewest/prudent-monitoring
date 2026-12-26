import { USERS, type TestDb, type Who } from "../../supabase/tests/harness";
import type { DataApi, FakeUser } from "./fake-supabase";
import { storageApi } from "./storage-api";

/**
 * A stand-in for Supabase's Data API over the project's real SQL, so the app's own queries meet the
 * real grants, row-level security and triggers. It covers only the query features the app uses and
 * throws on anything else. The real API is checked by the e2e tests.
 */
type ForeignKey = { name: string; from: string; column: string; to: string };
type Item = { alias: string; name: string; hint?: string; children?: Item[] };

const id = (name: string) => {
  if (!/^\w+$/.test(name)) throw new Error(`Not faked: name "${name}"`);
  return `"${name}"`;
};

/** "id, investor:organizations!transactions_investor_org_id_fkey(name)" -> columns and related tables. */
function parseSelect(text: string): Item[] {
  const parts: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (text[i] === "(") depth++;
    if (text[i] === ")") depth--;
    if (i === text.length || (text[i] === "," && depth === 0)) { parts.push(text.slice(start, i).trim()); start = i + 1; }
  }
  return parts.map((part) => {
    if (part === "*") return { alias: "*", name: "*" };
    const match = part.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?(?:\(([\s\S]*)\))?$/);
    if (!match) throw new Error(`Not faked: select "${part}"`);
    const [, alias, name, hint, inner] = match;
    return { alias: alias ?? name, name, hint, children: inner === undefined ? undefined : parseSelect(inner) };
  });
}

/** Stands in for the service-role key. Only a request that carries it runs as the service role. */
export const SERVICE_KEY = "fake-service-key-never-shown";

export async function dataApi(db: TestDb): Promise<DataApi> {
  const keys = await db.as<ForeignKey>("postgres", `
    select c.conname as name, c.conrelid::regclass::text as from, a.attname as column, c.confrelid::regclass::text as to
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace`);
  const types = new Map((await db.as<{ name: string; type: string }>("postgres", `
    select a.attrelid::regclass::text || '.' || a.attname as name, format_type(a.atttypid, null) as type
    from pg_attribute a join pg_class c on c.oid = a.attrelid
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0`)).map(({ name, type }) => [name, type]));
  const storage = storageApi(db);

  function select(table: string, alias: string, items: Item[], where: string): string {
    const columns = items.map((item, i) => {
      if (item.name === "*") return `${alias}.*`;
      if (!item.children) return `${alias}.${id(item.name)} as ${id(item.alias)}`;
      const links = keys.filter((k) =>
        ((k.from === table && k.to === item.name) || (k.from === item.name && k.to === table)) &&
        (!item.hint || item.hint === k.name || item.hint === k.column));
      // The real API refuses an ambiguous or missing relationship too.
      if (links.length !== 1) throw new Error(`${links.length} relationships from ${table} to ${item.name}`);
      const [link] = links, child = `${alias}_${i}`;
      return link.from === table
        ? `(select row_to_json(r) from (${select(item.name, child, item.children, `${child}.id = ${alias}.${id(link.column)}`)}) r) as ${id(item.alias)}`
        : `(select coalesce(json_agg(r), '[]') from (${select(item.name, child, item.children, `${child}.${id(link.column)} = ${alias}.id`)}) r) as ${id(item.alias)}`;
    });
    return `select ${columns.join(", ")} from public.${id(table)} ${alias} where ${where}`;
  }

  /** The row filters in a URL as SQL, compared as each column's own type. Their values join `params`. */
  function filters(table: string, url: URL, params: unknown[]): string {
    const where = ["true"];
    for (const [key, value] of url.searchParams) {
      if (["select", "order", "limit", "offset"].includes(key)) continue;
      if (value === "is.null") { where.push(`t.${id(key)} is null`); continue; }
      const [, operator, operand] = value.match(/^(eq|in)\.([\s\S]*)$/) ?? [];
      if (!operator) throw new Error(`Not faked: filter ${key}=${value}`);
      params.push(operator === "eq" ? [operand] : operand.slice(1, -1).split(",").map((v) => v.replace(/^"|"$/g, "")));
      where.push(`t.${id(key)} = any($${params.length}::text[]::${types.get(`${table}.${key}`)}[])`);
    }
    return where.join(" and ");
  }

  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>) => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };

  return ({ method, url, headers, body, bytes, userId }) => inTurn(async () => {
    const who: Who = headers.apikey === SERVICE_KEY && headers.authorization === `Bearer ${SERVICE_KEY}` ? "service_role" : (Object.keys(USERS) as (keyof typeof USERS)[]).find((name) => USERS[name] === userId) ?? "anon";
    if (url.pathname.startsWith("/storage/")) return storage.call(method, url, who, String(headers["content-type"]), bytes);

    const table = url.pathname.replace("/rest/v1/", "");
    const one = String(headers.accept).includes("vnd.pgrst.object+json");
    const prefer = String(headers.prefer ?? "");
    const items = parseSelect(url.searchParams.get("select") ?? "id");
    const answer = (rows: unknown[], status: number, extra?: Record<string, string>) =>
      !one ? { status, body: rows, headers: extra }
      : rows.length === 1 ? { status, body: rows[0] }
      : { status: 406, body: { code: "PGRST116", message: "Cannot coerce the result to a single JSON object" } };

    try {
      if (method === "GET" || method === "HEAD") { // HEAD asks for the count alone
        const params: unknown[] = [];
        const where = filters(table, url, params);
        const sorted = url.searchParams.getAll("order").flatMap((value) => value.split(",")).map((o) => {
          const [column, direction] = o.split(".");
          return `t.${id(column)} ${direction === "desc" ? "desc" : "asc"}`;
        });
        const [limit, offset] = [url.searchParams.get("limit"), url.searchParams.get("offset")];
        const rows = await db.as<{ r: unknown }>(who,
          `select row_to_json(r) as r from (${select(table, "t", items, where)}
            ${sorted.length ? `order by ${sorted}` : ""} ${limit ? `limit ${Number(limit)}` : ""} offset ${Number(offset ?? 0)}) r`, params);
        if (!prefer.includes("count=exact")) return answer(rows.map(({ r }) => r), 200);
        const [{ n }] = await db.as<{ n: number }>(who, `select count(*)::int n from public.${id(table)} t where ${where}`, params);
        return answer(rows.map(({ r }) => r), 200, { "content-range": `${rows.length ? `${Number(offset ?? 0)}-${Number(offset ?? 0) + rows.length - 1}` : "*"}/${n}` });
      }
      const sent = body ? JSON.parse(body) as Record<string, unknown> : {};
      if (method === "POST" && table.startsWith("rpc/")) {
        const names = Object.keys(sent).map((name, i) => `${id(name)} => $${i + 1}`);
        const [{ result }] = await db.as(who, `select public.${id(table.replace("rpc/", ""))}(${names}) as result`, Object.values(sent));
        return result === "" ? { status: 204 } : { status: 200, body: result }; // "" is how a void function answers
      }
      const returning = prefer.includes("return=representation");
      const columns = Object.keys(sent).map(id);
      const row = `json_populate_record(null::public.${id(table)}, $1::json)`;
      if (method === "POST") {
        const rows = await db.as(who, `insert into public.${id(table)} (${columns}) select ${columns} from ${row}
          ${returning ? `returning ${items.map((item) => id(item.name))}` : ""}`, [body]);
        return returning ? answer(rows, 201) : { status: 201 };
      }
      if (method === "PATCH" || method === "DELETE") {
        const params: unknown[] = method === "PATCH" ? [body] : [];
        const where = filters(table, url, params);
        const change = method === "PATCH"
          ? `update public.${id(table)} t set ${columns.map((c) => `${c} = r.${c}`)} from ${row} r`
          : `delete from public.${id(table)} t`;
        const rows = await db.as(who, `${change} where ${where} returning ${items.map((item) => `t.${id(item.name)}`)}`, params);
        return returning ? answer(rows, 200) : { status: 204 };
      }
      throw new Error(`Not faked: ${method} ${table}`);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (typeof code !== "string") throw error;
      if (code === "42883" && table.startsWith("rpc/")) return { status: 404, body: { code: "PGRST202", message: "Could not find the function" } };
      const status = /^PT\d{3}$/.test(code) ? Number(code.slice(2)) : code === "42501" ? 403 : code === "23505" || code === "23503" ? 409 : 400;
      return { status, body: { code, message: (error as Error).message, details: null, hint: null } };
    }
  });
}

/** Logins for the people the test database is set up with. */
export const databaseUsers: FakeUser[] = Object.entries(USERS).map(([name, userId]) => ({
  id: userId, email: `${name.toLowerCase()}@demo.test`, password: "offline-tests-only", profile: null,
}));
