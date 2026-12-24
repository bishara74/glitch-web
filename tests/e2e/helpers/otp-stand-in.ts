import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { person, sessionEnding } from "../../../src/server/db/testing/fake-session";

// A local process that imitates only the Auth/Data API calls used by T-029. No messages leave it.
const numberRequests = new Map<string, number>();
const sent = new Set<string>();
const confirmed = "2026-12-23T22:00:00Z";
let signedInPhone = "";
let verified = false;

const authUser = () => ({
  ...person,
  phone: signedInPhone.slice(1),
  phone_confirmed_at: confirmed,
});

function reply(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", "http://localhost");
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(Buffer.from(part));
  const body = parts.length
    ? (JSON.parse(Buffer.concat(parts).toString()) as Record<string, unknown>)
    : {};

  if (url.pathname === "/") return reply(response, 200, {});
  if (url.pathname === "/rest/v1/rpc/hit_rate_limit" && request.method === "POST") {
    const key = String(body.p_key);
    const hits = (numberRequests.get(key) ?? 0) + 1;
    numberRequests.set(key, hits);
    if (body.p_limit !== 3 || body.p_window !== "10 minutes") return reply(response, 400, {});
    return reply(response, 200, hits <= 3);
  }
  if (url.pathname === "/auth/v1/otp" && request.method === "POST") {
    if (body.channel !== "whatsapp" || typeof body.phone !== "string")
      return reply(response, 400, {});
    sent.add(body.phone);
    return reply(response, 200, {});
  }
  if (url.pathname === "/auth/v1/verify" && request.method === "POST") {
    if (
      typeof body.phone !== "string" ||
      !sent.has(body.phone) ||
      body.token !== "123456" ||
      body.type !== "sms"
    ) {
      return reply(response, 403, { code: "otp_expired", message: "Stand-in code refused" });
    }
    signedInPhone = body.phone;
    sent.delete(body.phone);
    verified = false;
    return reply(response, 200, { ...sessionEnding(3600), user: authUser() });
  }
  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
    if (
      body.auth_code !== "stand-in-google-code" ||
      typeof body.code_verifier !== "string" ||
      !body.code_verifier
    )
      return reply(response, 400, {});
    verified = true;
    return reply(response, 200, { ...sessionEnding(3600), user: person });
  }
  if (url.pathname === "/rest/v1/profiles" && request.method === "PATCH") {
    verified =
      url.searchParams.get("id") === `eq.${person.id}` &&
      url.searchParams.get("deleted_at") === "is.null" &&
      body.phone_e164 === signedInPhone &&
      body.phone_verified_at === confirmed;
    return reply(response, verified ? 200 : 400, verified ? { id: person.id } : {});
  }
  if (url.pathname === "/auth/v1/user" && verified) return reply(response, 200, authUser());
  if (url.pathname === "/rest/v1/profiles" && verified)
    return reply(response, 200, [
      { id: person.id, role: "customer", locale: "ar", full_name: null },
    ]);
  return reply(response, 404, { message: "Not part of the sign-in stand-in" });
}

const port = Number(process.argv[2]);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
  throw new Error("Give the stand-in a local port");
createServer((request, response) => {
  void handle(request, response).catch(() => reply(response, 500, {}));
}).listen(port, "localhost");
