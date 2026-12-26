/**
 * Made-up values that let the production server start for the browser tests.
 * None of them opens anything. They are set as real environment variables, so
 * they win over a developer's `.env.local`: a server the tests start stays off live services.
 */
export const testEnv = {
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-only-publishable-key",
  SUPABASE_SECRET_KEY: "test-only-supabase-key",
  GGLEAP_BASE_URL: "http://localhost:4010",
  GGLEAP_AUTH_TOKEN: "test-only-ggleap-token",
  JOB_SECRET: "test-only-job-secret-not-a-real-one",
  // Optional ones too: a gap would be filled from the shell or `.env.local`.
  OWNER_EMAILS: "",
  FAKE_GGLEAP: "0",
  TURNSTILE_SITE_KEY: "",
  TURNSTILE_SECRET_KEY: "",
  WHATSAPP_OTP_ENABLED: "0",
  VERCEL_ENV: "",
} as const;

function isOnThisComputer(address: string | undefined): boolean {
  if (!address || !URL.canParse(address)) return false;
  return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(address).hostname);
}

/**
 * The environment for the tests' web server. With SUPABASE_LOCAL=1 a local
 * Supabase is running, and its address and keys come from `source`. Otherwise
 * the made-up values win, so real keys in a shell never reach the tests.
 */
export function webServerEnv(source: Record<string, string | undefined>): Record<string, string> {
  if (source.SUPABASE_LOCAL !== "1") return { ...testEnv };
  if (!isOnThisComputer(source.NEXT_PUBLIC_SUPABASE_URL)) {
    // Names only: the address and the keys may be real.
    throw new Error("With SUPABASE_LOCAL=1, NEXT_PUBLIC_SUPABASE_URL must be on this computer.");
  }
  // Empty, not left out: Next.js would fill a gap from `.env.local`.
  return {
    ...testEnv,
    NEXT_PUBLIC_SUPABASE_URL: source.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: source.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
    SUPABASE_SECRET_KEY: source.SUPABASE_SECRET_KEY ?? "",
  };
}
