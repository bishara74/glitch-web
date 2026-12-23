import { combineChunks, createChunks, stringFromBase64URL, stringToBase64URL } from "@supabase/ssr";
import { expect, test, type BrowserContext } from "@playwright/test";
import {
  codeFromGoogle,
  createTestUser,
  deleteTestUser,
  queryStack,
  signIn,
  type TestUser,
} from "./helpers/sign-in";

test.describe("the sign-in callback", () => {
  test("without a code it says the sign-in failed", async ({ page, baseURL }) => {
    await page.goto("/auth/callback?error=access_denied&next=%2F%3Fday%3D1");
    expect(page.url()).toBe(`${baseURL}/?day=1&sign_in=failed`);
  });

  for (const next of [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/%2F/evil.example",
  ]) {
    test(`never leaves the site for next=${next}`, async ({ request, baseURL }) => {
      const response = await request.get("/auth/callback", { params: { next }, maxRedirects: 0 });
      expect(response.status()).toBe(307);
      expect(response.headers().location).toBe(`${baseURL}/?sign_in=failed`);
    });
  }
});

type Session = { access_token: string; refresh_token: string; expires_at: number };

/** The session as the browser holds it, in one cookie or several numbered parts. */
async function savedSession(context: BrowserContext) {
  const cookies = (await context.cookies()).filter(({ name }) => /-auth-token(\.\d+)?$/.test(name));
  const [first] = cookies;
  if (!first) return undefined;
  const key = first.name.replace(/\.\d+$/, "");
  const value = await combineChunks(key, (name) => cookies.find((c) => c.name === name)?.value);
  const session = JSON.parse(stringFromBase64URL((value ?? "").replace("base64-", ""))) as Session;
  return { key, cookies, session };
}

/** Asks Supabase, not the cookie. */
async function personBehind(session: Session | undefined): Promise<string | undefined> {
  const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
      Authorization: `Bearer ${session?.access_token}`,
    },
  });
  return ((await response.json()) as { id?: string }).id;
}

test.describe("signing in", { tag: "@supabase" }, () => {
  test.skip(process.env.SUPABASE_LOCAL !== "1", "Needs a local Supabase stack");

  let user: TestUser;
  test.beforeEach(async () => {
    user = await createTestUser();
  });
  test.afterEach(async () => deleteTestUser(user));

  test("gives a profile and a session that survives a reload", async ({ page, baseURL = "" }) => {
    await signIn(page, user, baseURL, "/?from=callback");
    expect(page.url()).toBe(`${baseURL}/?from=callback`);

    const profiles = await queryStack(
      "select full_name, role::text from public.profiles where id = $1",
      [user.id],
    );
    expect(profiles).toEqual([{ full_name: "Lina", role: "customer" }]);

    await page.reload();
    const saved = await savedSession(page.context());
    expect(await personBehind(saved?.session)).toBe(user.id);
    expect(saved?.cookies.every(({ httpOnly, sameSite }) => httpOnly && sameSite === "Lax")).toBe(
      true,
    );
    expect(await page.evaluate(() => document.cookie)).not.toContain("auth-token");
  });

  test("renews a session that ran out, on the next page load", async ({ page, baseURL = "" }) => {
    await signIn(page, user, baseURL);
    const before = await savedSession(page.context());
    if (!before) throw new Error("There is no session cookie");

    // Same session, but the browser's copy says it has run out.
    const expired = JSON.stringify({ ...before.session, expires_at: 1 });
    const parts = createChunks(before.key, `base64-${stringToBase64URL(expired)}`);
    await page.context().clearCookies();
    await page
      .context()
      .addCookies(parts.map(({ name, value }) => ({ name, value, url: baseURL, httpOnly: true })));

    await page.reload();
    const after = await savedSession(page.context());
    expect(after?.session.refresh_token).not.toBe(before.session.refresh_token);
    expect(after?.session.expires_at).toBeGreaterThan(Date.now() / 1000);
    expect(await personBehind(after?.session)).toBe(user.id);
  });

  test("a code is useless in another browser", async ({ browser, page, baseURL = "" }) => {
    const code = await codeFromGoogle(page.context(), user, baseURL);
    const stranger = await browser.newContext();
    const strangerPage = await stranger.newPage();
    await strangerPage.goto(`${baseURL}/auth/callback?code=${code}`);
    expect(strangerPage.url()).toBe(`${baseURL}/?sign_in=failed`);
    expect(await savedSession(stranger)).toBeUndefined();
    await stranger.close();
  });
});
