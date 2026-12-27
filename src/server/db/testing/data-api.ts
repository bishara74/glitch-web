import type { Actor, TestDatabase } from "./database";

const name = /^[a-z][a-z0-9_]*$/;
const safe = (text: string) => {
  if (!name.test(text)) throw new Error(`The stand-in does not know "${text}"`);
  return text;
};
const refusal = (status: number, code: string, message: string) =>
  Response.json({ code, message, details: null, hint: null }, { status });

/** Who a request is from: the session's token, else the key. As the real gateway does it. */
function callerOf(headers: Headers, secretKey: string): Actor {
  const payload = headers.get("authorization")?.replace("Bearer ", "").split(".")[1];
  if (payload) {
    const { sub } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { sub: string };
    return { id: sub };
  }
  return headers.get("apikey") === secretKey ? "server" : "anonymous";
}

/** `select`, `eq` and `is null`: what the code under test uses. Anything else throws. */
function selectFrom(table: string, query: URLSearchParams) {
  const params: string[] = [];
  const where = [...query].flatMap(([column, filter]) => {
    if (column === "select") return [];
    if (filter === "is.null") return [`${safe(column)} is null`];
    if (!filter.startsWith("eq.")) throw new Error(`The stand-in does not know "${filter}"`);
    params.push(filter.slice(3));
    return [`${safe(column)}::text = $${params.length}`];
  });
  const columns = (query.get("select") ?? "").split(",").map(safe).join(", ");
  const rows = `select ${columns} from public.${safe(table)}
    ${where.length ? `where ${where.join(" and ")}` : ""}`;
  return { sql: `select coalesce(jsonb_agg(r), '[]') as answer from (${rows}) r`, params };
}

/**
 * A `fetch` that answers as Supabase's Auth and Data API would, from the test database, with its
 * roles, grants and policies. So the code under test runs whole, down to the tables. The real ones
 * are in the tests that need the real stack. `unreachable` says which paths get no answer.
 */
export function dataApi(
  db: TestDatabase,
  { secretKey, unreachable }: { secretKey: string; unreachable: (path: string) => boolean },
): typeof fetch {
  return async (input, init) => {
    const { hostname, pathname, searchParams } = new URL(String(input));
    if (hostname !== "localhost") throw new Error("Only Supabase may be called");
    if (unreachable(pathname)) return refusal(500, "XX000", "Made up for the test");
    const headers = new Headers(init?.headers);
    const actor = callerOf(headers, secretKey);
    const [, , , resource = "", procedure = ""] = pathname.split("/");

    if (pathname === "/auth/v1/user") {
      const id = typeof actor === "string" ? "" : actor.id;
      const { rows } = await db.admin("select id from auth.users where id::text = $1", [id]);
      return rows[0]
        ? Response.json({ id, aud: "authenticated" })
        : refusal(403, "user_not_found", "No such user");
    }
    if (!pathname.startsWith("/rest/v1/")) throw new Error(`Unexpected call to ${pathname}`);
    try {
      if (resource === "rpc") {
        const body = Object.entries(JSON.parse(String(init?.body)) as object);
        const named = body.map(([key], n) => `${safe(key)} => $${n + 1}`).join(", ");
        const sql = `select to_jsonb(public.${safe(procedure)}(${named})) as answer`;
        const values = body.map(([, value]) => value as unknown);
        return Response.json(
          (await db.as<{ answer: unknown }>(actor, sql, values)).rows[0]?.answer,
        );
      }
      const { sql, params } = selectFrom(resource, searchParams);
      const { rows } = await db.as<{ answer: unknown[] }>(actor, sql, params);
      const found = rows[0]?.answer ?? [];
      if (!headers.get("accept")?.includes("pgrst.object")) return Response.json(found);
      return found.length === 1
        ? Response.json(found[0])
        : refusal(406, "PGRST116", "Not exactly one row");
    } catch (error) {
      const { code = "XX000", message } = error as Error & { code?: string };
      return refusal(400, code, message);
    }
  };
}
