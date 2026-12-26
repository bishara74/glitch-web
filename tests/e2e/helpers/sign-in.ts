import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { test, type BrowserContext, type Page } from "@playwright/test";
import { Client } from "pg";
import {
  parseLocalApiUrl,
  parseLocalDatabaseUrl,
} from "../../../src/server/db/testing/local-address";

export type TestUser = { id: string; email: string };

/** Runs one statement on the local stack's database, as its admin. */
export async function queryStack<Row>(sql: string, params: unknown[]): Promise<Row[]> {
  const client = new Client(parseLocalDatabaseUrl(process.env.SUPABASE_DB_URL));
  await client.connect();
  try {
    return (await client.query(sql, params)).rows as Row[];
  } finally {
    await client.end();
  }
}

function authAdmin(path: string, init: RequestInit): Promise<Response> {
  const api = parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  return fetch(`${api}/auth/v1/admin/users${path}`, {
    ...init,
    headers: { apikey: process.env.SUPABASE_SECRET_KEY ?? "", "Content-Type": "application/json" },
  });
}

/** Where Playwright serves the app. */
export function siteAddress(): string {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("playwright.config.ts sets no baseURL");
  return baseURL;
}

export async function createTestUser(): Promise<TestUser> {
  const email = `${randomUUID()}@example.test`;
  const body = JSON.stringify({ email, email_confirm: true, user_metadata: { full_name: "Lina" } });
  const response = await authAdmin("", { method: "POST", body });
  if (!response.ok) throw new Error(`Could not create the test user (${response.status})`);
  const { id } = (await response.json()) as { id: string };
  return { id, email };
}

export async function deleteTestUser({ id }: TestUser): Promise<void> {
  await authAdmin(`/${id}`, { method: "DELETE" });
}

/**
 * Begins a sign-in as `signInWithGoogle` does, with the same library, and gives the browser the
 * cookie that action would set. Then stands in for Google alone: it marks the sign-in that Supabase
 * recorded as belonging to this person. Returns the one-time code Supabase would send to our callback.
 */
export async function codeFromGoogle(context: BrowserContext, user: TestUser): Promise<string> {
  const api = parseLocalApiUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const cookies = new Map<string, string>();
  const client = createServerClient(api, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "", {
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: (changes) => changes.forEach(({ name, value }) => cookies.set(name, value)),
    },
  });
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${siteAddress()}/auth/callback` },
  });
  if (error) throw error;

  // Supabase answers with a redirect to Google, which is not followed.
  const toGoogle = await fetch(data.url, { redirect: "manual" });
  const target = toGoogle.headers.get("location") ?? "";
  if (!URL.canParse(target) || new URL(target).hostname !== "accounts.google.com") {
    throw new Error(`Supabase did not send the browser to Google (${toGoogle.status})`);
  }

  // Record the confirmed Google identity that the provider callback would have supplied.
  await queryStack(
    `insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at, last_sign_in_at)
     values (gen_random_uuid(), $1::uuid, $1::uuid::text, 'google', jsonb_build_object('sub', $1::uuid::text, 'email', $2::text, 'email_verified', true), now(), now(), now())
     on conflict (provider_id, provider) do nothing`,
    [user.id, user.email],
  );

  const challenge = new URL(data.url).searchParams.get("code_challenge");
  const [flow] = await queryStack<{ auth_code: string }>(
    `update auth.flow_state
     set user_id = $1, auth_code = coalesce(auth_code, gen_random_uuid()::text),
         auth_code_issued_at = now()
     where code_challenge = $2 returning auth_code`,
    [user.id, challenge],
  );
  if (!flow) throw new Error("Supabase kept no record of the sign-in");

  await context.addCookies(
    [...cookies].map(([name, value]) => ({ name, value, url: siteAddress(), httpOnly: true })),
  );
  return flow.auth_code;
}

/** Signs in through the app's own callback. Ends on `next`, or on the person's home page. */
export async function signIn(page: Page, user: TestUser, next?: string): Promise<void> {
  const code = await codeFromGoogle(page.context(), user);
  await page.goto(`/auth/callback?${new URLSearchParams({ code, ...(next && { next }) })}`);
}
