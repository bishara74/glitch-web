import { combineChunks, createChunks, stringFromBase64URL, stringToBase64URL } from "@supabase/ssr";
import { expect, test, type BrowserContext } from "@playwright/test";
import {
  codeFromGoogle,
  createTestUser,
  deleteTestUser,
  queryStack,
  signIn,
  siteAddress,
  type TestUser,
} from "./helpers/sign-in";

test.describe("the sign-in callback", () => {
  test("without a code it says the sign-in failed", async ({ page, baseURL }) => {
    await page.goto("/auth/callback?error=access_denied&next=%2Fen%3Fday%3D1");
    await expect(page.getByRole("dialog", { name: "Welcome back." })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/en?day=1`);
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

  test("a failed sign-in without a page to go back to keeps the chosen language", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/auth/callback?error=access_denied");
    await expect(page.getByRole("dialog", { name: "أهلاً من جديد" })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/ar`);
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: siteAddress() }]);
    await page.goto("/auth/callback?error=access_denied");
    await expect(page.getByRole("dialog", { name: "Welcome back." })).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/en`);
  });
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

  test("gives a profile and a session that survives a reload", async ({ page }) => {
    await signIn(page, user, "/en?from=callback&name=%D8%B1");
    expect(page.url()).toBe(`${siteAddress()}/en?from=callback&name=%D8%B1`);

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

  for (const [locale, title] of [
    ["ar", "اختار محطتك"],
    ["en", "Pick your station."],
  ] as const) {
    test(`lands on the home page in the person's language: ${locale}`, async ({ page }) => {
      await queryStack("update public.profiles set locale = $2 where id = $1", [user.id, locale]);
      await signIn(page, user);
      expect(page.url()).toBe(`${siteAddress()}/${locale}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      expect(await personBehind((await savedSession(page.context()))?.session)).toBe(user.id);
    });
  }

  test("renews a session that ran out, on the next page load", async ({ page }) => {
    await signIn(page, user);
    const before = await savedSession(page.context());
    if (!before) throw new Error("There is no session cookie");

    // Same session, but the browser's copy says it has run out.
    const expired = JSON.stringify({ ...before.session, expires_at: 1 });
    const parts = createChunks(before.key, `base64-${stringToBase64URL(expired)}`);
    await page.context().clearCookies();
    await page
      .context()
      .addCookies(
        parts.map(({ name, value }) => ({ name, value, url: siteAddress(), httpOnly: true })),
      );

    await page.reload();
    const after = await savedSession(page.context());
    expect(after?.session.refresh_token).not.toBe(before.session.refresh_token);
    expect(after?.session.expires_at).toBeGreaterThan(Date.now() / 1000);
    expect(await personBehind(after?.session)).toBe(user.id);
  });

  test("a code is useless in another browser", async ({ browser, page }) => {
    const code = await codeFromGoogle(page.context(), user);
    const stranger = await browser.newContext();
    const strangerPage = await stranger.newPage();
    await strangerPage.goto(`${siteAddress()}/auth/callback?code=${code}`);
    await expect(strangerPage.getByRole("dialog", { name: "أهلاً من جديد" })).toBeVisible();
    await expect(strangerPage).toHaveURL(`${siteAddress()}/ar`);
    expect(await savedSession(stranger)).toBeUndefined();
    await stranger.close();
  });
});
