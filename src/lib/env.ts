import "server-only";
import { z } from "zod";

export { publicEnv } from "./env.public";

type Source = Record<string, string | undefined>;

/** The error text for one variable. It must never include the value. */
const rule = (text: string) => (issue: { input?: unknown }) =>
  issue.input === undefined ? "is missing" : text;

const required = z.string({ error: rule("must be text") });

const url = (text: string, accepts: (parsed: URL) => boolean) =>
  required.refine((value) => URL.canParse(value) && accepts(new URL(value)), { error: text });

const webUrl = url("must be a full address starting with https:// or http://", ({ protocol }) =>
  ["https:", "http:"].includes(protocol),
);

// The ggLeap token travels to this address, so plain http is for the local fake only.
const ggLeapUrl = url(
  "must be a full address starting with https:// (http:// only for localhost)",
  ({ protocol, hostname }) =>
    protocol === "https:" ||
    (protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname)),
);

/** True for `sb_secret_…` keys and for old-style keys: JWTs with the role `service_role`. */
function isSupabaseSecret(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(key.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    return z.object({ role: z.literal("service_role") }).safeParse(payload).success;
  } catch {
    return false; // Not a JWT.
  }
}

const emailList = z
  .string()
  .default("")
  .transform((list) =>
    list
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  )
  .refine((emails) => emails.every((email) => z.email().safeParse(email).success), {
    error: "must be email addresses separated by commas",
  });

const serverSchema = z.object({
  NEXT_PUBLIC_SITE_URL: webUrl,
  NEXT_PUBLIC_SUPABASE_URL: webUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: required.refine((key) => !isSupabaseSecret(key), {
    error: "must be the publishable key: this is a secret key, and the browser would receive it",
  }),
  SUPABASE_SECRET_KEY: required,
  GGLEAP_BASE_URL: ggLeapUrl,
  GGLEAP_AUTH_TOKEN: required,
  JOB_SECRET: required.min(32, { error: "must be at least 32 characters" }),
  OWNER_EMAILS: emailList,
  FAKE_GGLEAP: z.enum(["0", "1"], { error: "must be 0 or 1" }).default("0"),
  VERCEL_ENV: z
    .enum(["production", "preview", "development"], {
      error: "must be production, preview or development",
    })
    .optional(),
});

/** Every variable the app reads. The browser tests check that they set all of them. */
export const serverEnvNames = Object.keys(serverSchema.shape);

export type ServerEnv = z.output<typeof serverSchema>;

/** Trims what pasting adds; an empty value counts as missing. */
function clean(source: Source): Source {
  return Object.fromEntries(
    serverEnvNames.map((name) => [name, source[name]?.trim() || undefined]),
  );
}

/** Checks every variable and throws one error naming all the bad ones, never a value. */
export function parseServerEnv(source: Source): ServerEnv {
  const cleaned = clean(source);
  const result = serverSchema.safeParse(cleaned);
  const problems = result.success
    ? []
    : result.error.issues.map((issue) => `${String(issue.path[0])} ${issue.message}`);

  // Outside the schema, because Zod skips cross-field rules when a field is already wrong.
  if (cleaned.FAKE_GGLEAP === "1" && cleaned.VERCEL_ENV === "production") {
    problems.push("FAKE_GGLEAP must not be 1 when VERCEL_ENV is production");
  }

  if (!result.success || problems.length > 0) {
    // The Zod error is left out on purpose: it can carry the values.
    throw new Error(
      ["Environment variables are not right:", ...problems.map((line) => `- ${line}`)].join("\n"),
    );
  }
  return result.data;
}

let cached: ServerEnv | undefined;

/** The checked environment. Read on first use, then kept. */
export function serverEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
