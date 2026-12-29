import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { sessionEnding } from "../../../src/server/db/testing/fake-session";
import { testEnv } from "../test-env";
import { bookingStandIn } from "./booking-stand-in";

const requests = new Map<string, number[]>();
const challenges = new Set<string>();
const deliveredChallenges = new Set<string>();
const sent = new Set<string>();
const accounts = new Map<string, Account>();
const confirmed = "2026-12-23T22:00:00Z";
const fakeCaptchaSecret = "stand-in-turnstile-secret";

type Account = {
  id: string;
  email: string | null;
  emailConfirmed: boolean;
  password: string | null;
  authPhone: string | null;
  phone: string | null;
  phoneVerifiedAt: string | null;
};

function accountFor(recipient: string) {
  let account = accounts.get(recipient);
  if (!account) {
    account = {
      id: randomUUID(),
      email: recipient.startsWith("+") ? null : recipient,
      emailConfirmed: false,
      password: null,
      authPhone: recipient.startsWith("+") ? recipient : null,
      phone: null,
      phoneVerifiedAt: null,
    };
    accounts.set(recipient, account);
  }
  return account;
}

function authUser(account: Account) {
  return {
    id: account.id,
    aud: "authenticated",
    ...(account.email && { email: account.email }),
    ...(account.emailConfirmed && { email_confirmed_at: confirmed }),
    ...(account.authPhone && {
      phone: account.authPhone.slice(1),
      phone_confirmed_at: confirmed,
    }),
  };
}

function session(account: Account) {
  const value = sessionEnding(3600);
  const [header, raw, signature] = value.access_token.split(".");
  const claims = JSON.parse(Buffer.from(raw, "base64url").toString()) as object;
  const access = Buffer.from(JSON.stringify({ ...claims, sub: account.id })).toString("base64url");
  return { ...value, access_token: [header, access, signature].join("."), user: authUser(account) };
}

function signedIn(request: IncomingMessage) {
  try {
    const raw = request.headers.authorization?.split(".")[1];
    if (!raw) return;
    const { sub } = JSON.parse(Buffer.from(raw, "base64url").toString()) as { sub: string };
    return [...accounts.values()].find(({ id }) => id === sub);
  } catch {
    return;
  }
}

function confirmEmail(account: Account) {
  if (!account.emailConfirmed) account.password = null;
  account.emailConfirmed = true;
}

function reply(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", "http://localhost");
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(Buffer.from(part));
  const raw = Buffer.concat(parts).toString();
  if (url.pathname === "/") return reply(response, 200, {});

  if (url.pathname === "/turnstile/siteverify") {
    const data = new URLSearchParams(raw);
    const token = data.get("response") ?? "";
    const success =
      data.get("secret") === fakeCaptchaSecret &&
      token.startsWith("stand-in-captcha-") &&
      !challenges.has(token);
    if (success) challenges.add(token);
    return reply(response, 200, { success, action: "account-otp", hostname: "localhost" });
  }

  const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  if (url.pathname === "/_stand-in/reset-limits" && request.method === "POST") {
    requests.clear();
    return reply(response, 200, {});
  }

  if (url.pathname === "/_stand-in/identity" && request.method === "GET") {
    const account = accounts.get(url.searchParams.get("email") ?? "");
    return reply(
      response,
      account ? 200 : 404,
      account
        ? {
            id: account.id,
            phone: account.phone,
            phoneVerifiedAt: account.phoneVerifiedAt,
          }
        : {},
    );
  }

  const accountOf = (email: string) => accounts.get(email)?.id;
  const booked = bookingStandIn({ method: request.method ?? "", url, body, accountOf });
  if (booked !== undefined) return reply(response, 200, booked);

  if (url.pathname === "/rest/v1/rpc/hit_rate_limit" && request.method === "POST") {
    const { p_key: key, p_limit: limit, p_window: window } = body;
    if (typeof key !== "string" || typeof limit !== "number" || window !== "10 minutes")
      return reply(response, 400, {});
    const now = Date.now();
    const recent = (requests.get(key) ?? []).filter((at) => at > now - 600_000);
    if (recent.length >= limit) return reply(response, 200, false);
    requests.set(key, [...recent, now]);
    return reply(response, 200, true);
  }

  if (
    url.pathname === "/auth/v1/signup" &&
    typeof body.email === "string" &&
    typeof body.password === "string"
  ) {
    const account = accountFor(body.email);
    if (!account.emailConfirmed) account.password = body.password;
    return reply(response, 200, authUser(account));
  }

  if (url.pathname === "/auth/v1/otp" && request.method === "POST") {
    const token = (body.gotrue_meta_security as { captcha_token?: string } | undefined)
      ?.captcha_token;
    if (
      request.headers.apikey !== testEnv.SUPABASE_SECRET_KEY ||
      !token ||
      !challenges.has(token) ||
      deliveredChallenges.has(token)
    )
      return reply(response, 400, { code: "captcha_failed" });
    deliveredChallenges.add(token);
    const recipient =
      typeof body.email === "string" && body.create_user === true
        ? body.email
        : body.channel === "whatsapp" && typeof body.phone === "string"
          ? body.phone
          : null;
    if (!recipient) return reply(response, 400, {});
    if (recipient.endsWith("@throttled.example.test")) {
      return reply(response, 429, { code: "over_email_send_rate_limit" });
    }
    const account = accountFor(recipient);
    if (!account.emailConfirmed) account.password = null;
    sent.add(recipient);
    return reply(response, 200, {});
  }

  if (url.pathname === "/auth/v1/verify" && request.method === "POST") {
    const email = body.type === "email" && typeof body.email === "string" ? body.email : "";
    const phone = body.type === "sms" && typeof body.phone === "string" ? body.phone : "";
    const recipient = email || phone;
    if (email.startsWith("provider-limited-")) {
      return reply(response, 429, { code: "over_request_rate_limit" });
    }
    if (
      request.headers.apikey !== testEnv.SUPABASE_SECRET_KEY ||
      !sent.has(recipient) ||
      body.token !== "123456"
    ) {
      return reply(response, 403, { code: "otp_expired" });
    }
    const account = accountFor(recipient);
    if (email) confirmEmail(account);
    sent.delete(recipient);
    if (email.startsWith("slow-focus-")) await new Promise((resolve) => setTimeout(resolve, 1800));
    return reply(response, 200, session(account));
  }

  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
    const code = body.auth_code;
    if (typeof code !== "string" || !code.startsWith("stand-in-google:") || !body.code_verifier)
      return reply(response, 400, {});
    const email = code.slice("stand-in-google:".length);
    if (!/^[a-z0-9-]+@example\.test$/.test(email)) return reply(response, 400, {});
    const account = accountFor(email);
    confirmEmail(account);
    return reply(response, 200, session(account));
  }

  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
    const account = typeof body.email === "string" ? accounts.get(body.email) : undefined;
    if (!account?.emailConfirmed || !account.password || account.password !== body.password)
      return reply(response, 400, { code: "invalid_credentials" });
    return reply(response, 200, session(account));
  }

  if (url.pathname === "/auth/v1/user") {
    const account = signedIn(request);
    return reply(response, account ? 200 : 401, account ? authUser(account) : {});
  }

  if (url.pathname === "/rest/v1/profiles") {
    const id = url.searchParams.get("id")?.slice(3);
    const account = [...accounts.values()].find((entry) => entry.id === id);
    const allowedRole = url.searchParams.get("role") === "eq.customer";
    const active = url.searchParams.get("deleted_at") === "is.null";
    if (request.method === "PATCH") {
      if (
        !account?.authPhone ||
        !allowedRole ||
        !active ||
        body.phone_e164 !== account.authPhone ||
        body.phone_verified_at !== confirmed
      ) {
        return reply(response, 400, {});
      }
      account.phone = account.authPhone;
      account.phoneVerifiedAt = confirmed;
      return reply(response, 200, { id });
    }
    if (request.method === "GET" && url.searchParams.get("select") === "id") {
      return reply(response, account && allowedRole && active ? 200 : 400, { id });
    }
    if (request.method === "GET" && account && signedIn(request)?.id === id)
      return reply(response, 200, [{ id, role: "customer", locale: "ar", full_name: null }]);
  }
  return reply(response, 404, { message: "Not part of the sign-in stand-in" });
}

const port = Number(process.argv[2]);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
  throw new Error("Give the stand-in a local port");
createServer((request, response) => {
  void handle(request, response).catch(() => reply(response, 500, {}));
}).listen(port, "localhost");
