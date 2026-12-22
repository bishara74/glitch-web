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
} as const;
