import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { doubleText, lostText } from "./helpers/text";

/* "One last step", on the dev pages: every state, the way there and back, and Google and back. */

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const picks = "d=pc&t=vip&s=20,21,22&at=20:00&len=120";

const states = {
  empty: "",
  signedIn: "who=in",
  noLogin: "login=0",
  whatsapp: "wa=1",
  addressFull: "hold=address_full",
  waiting: "hold=request_waiting",
  cookiesBlocked: "hold=cookies_needed",
  tooMany: "answer=too_many_requests",
  unanswered: "answer=unavailable",
  refused: "answer=too_far",
  sending: "answer=slow",
  loading: "state=loading",
} as const;

async function fill(page: Page, t: (typeof en)["details"]["signup"]) {
  await page.getByLabel(t.name).fill("Rami Khoury");
  await page.getByLabel(t.phone).fill("0599123456");
  await page.getByLabel(t.username).fill("rami_k");
  await page.getByLabel(t.password).fill("secret-pc");
}

for (const [locale, messages] of [
  ["ar", ar],
  ["en", en],
] as const) {
  const t = messages.details.signup;

  test.describe(`the details screen, ${locale}`, () => {
    for (const [state, query] of Object.entries(states)) {
      test(`${state}: axe, 320px and 200% text`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(`/${locale}/dev/book/signup?${query}`);
        if (state === "loading") await expect(page.getByText(t.loading)).toBeAttached();
        else await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.title);
        if (query.startsWith("answer=")) {
          if (state !== "signedIn") await fill(page, t);
          await page.locator("main footer button").click();
          await expect(page.locator("main footer [role=status]")).not.toBeEmpty();
        }
        const axe = new AxeBuilder({ page });
        // The waiting shapes have no heading yet.
        if (state === "loading") axe.disableRules("page-has-heading-one");
        expect((await axe.analyze()).violations).toEqual([]);
        await doubleText(page);
        expect(await lostText(page, "main")).toEqual([]);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      });
    }

    test("marks the mistakes and takes the keyboard to the first", async ({ page }) => {
      await page.goto(`/${locale}/dev/book/signup`);
      await page.locator("main footer button").click();
      await expect(page.getByLabel(t.name)).toBeFocused();
      await expect(page.getByText(t.passwordError)).toBeAttached();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });

    test("keeps what was typed over a reload, without the password", async ({ page }) => {
      await page.goto(`/${locale}/dev/book/signup`);
      await fill(page, t);
      await page.reload();
      await expect(page.getByLabel(t.name)).toHaveValue("Rami Khoury");
      await expect(page.getByLabel(t.username)).toHaveValue("rami_k");
      await expect(page.getByLabel(t.password)).toHaveValue("");
      await page.goto(`/${locale === "ar" ? "en" : "ar"}/dev/book/signup`);
      const other = (locale === "ar" ? en : ar).details.signup;
      await expect(page.getByLabel(other.phone)).toHaveValue("0599123456");
    });

    test("leads from Book to the request's page, and back keeps the choice", async ({
      page,
      isMobile,
    }) => {
      test.skip(!isMobile, "The sheet is the phone's");
      await page.goto(`/${locale}/dev/book?${picks}`);
      await page.getByRole("button", { name: messages.book.continue }).click();
      await page.getByRole("dialog").locator("footer button").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.title);
      expect(new URL(page.url()).searchParams.get("s")).toBe("20,21,22");

      await page.getByRole("button", { name: t.back }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(new URL(page.url()).searchParams.get("s")).toBe("20,21,22");

      await page.getByRole("dialog").locator("footer button").click();
      await fill(page, t);
      await page.locator("main:visible footer button").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        messages.requestPage.waitingTitle,
      );
    });

    for (const [way, label] of [
      ["email", messages.signIn.emailCode],
      ["WhatsApp", messages.signIn.whatsapp],
    ] as const) {
      test(`the ${way} code sheet sends no booking and loses nothing`, async ({ page }) => {
        await page.goto(`/${locale}/dev/book/signup?${picks}&wa=1`);
        await fill(page, t);
        const here = page.url();
        const opener = page.getByRole("button", {
          name: way === "email" ? t.emailCode : t.waCode,
        });
        await opener.click();
        const sheet = page.getByRole("dialog", { name: label });
        const address = sheet.locator("input:visible");
        const typed = way === "email" ? "guest@example.test" : "0599123456";
        await address.fill(typed);
        for (const send of [
          () => sheet.getByRole("button", { name: messages.signIn.sendCode }).click(),
          () => address.press("Enter"),
        ]) {
          await send();
          await expect(sheet.getByRole("alert")).toBeVisible();
          await expect(address).toHaveValue(typed);
          expect(page.url()).toBe(here);
          await expect(page.locator("main footer [role=status]")).toBeEmpty();
        }
        await page.keyboard.press("Escape");
        await expect(opener).toBeFocused();
        await expect(page.getByLabel(t.name)).toHaveValue("Rami Khoury");
        await expect(page.getByLabel(t.password)).toHaveValue("secret-pc");
      });
    }

    test("has nothing on it after going back from the request's page", async ({ page }) => {
      await page.goto(`/${locale}/dev/book/signup?${picks}`);
      await fill(page, t);
      await page.locator("main:visible footer button").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        messages.requestPage.waitingTitle,
      );
      await page.goBack();
      for (const label of [t.name, t.phone, t.username, t.password]) {
        await expect(page.getByLabel(label)).toHaveValue("");
      }
    });

    test("gives staff the WhatsApp message once they answer", async ({ page }) => {
      await page.goto(`/${locale}/dev/requests`);
      const words = messages.requestsPage;
      const name = "رامي خليل";
      await page.getByRole("button", { name: words.confirmFor.replace("{name}", name) }).click();
      const link = page
        .getByRole("link", { name: words.whatsappFor.replace("{name}", name) })
        .first();
      // The customer's language is Arabic, whatever the staff read.
      await expect(link).toHaveAttribute("href", /^https:\/\/wa\.me\/970599123456\?text=/);
      await expect(link).toHaveAttribute("target", "_blank");
      const href = new URL((await link.getAttribute("href")) ?? "");
      expect(href.searchParams.get("text")).toContain("معك GLITCH");
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
  });
}

test.describe("Google and back, with the local stand-in", { tag: "@auth-stand-in" }, () => {
  test.skip(process.env.SIGN_IN_STAND_IN !== "1", "Needs the message-free Auth stand-in");

  test("returns to the same choice with what was typed", async ({ page }) => {
    const t = en.details.signup;
    await page.goto(`/en/dev/book/signup?${picks}`);
    await page.route("**/auth/v1/authorize?**", async (route) => {
      const requested = new URL(route.request().url());
      const callback = new URL(requested.searchParams.get("redirect_to") ?? "");
      callback.searchParams.set("code", "stand-in-google:guest@example.test");
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    await fill(page, t);
    const left = page.url();
    const back = page.waitForURL((url) => url.href === left);
    await page.getByRole("button", { name: "Google" }).click();
    await back;
    await expect(page.getByLabel(t.name)).toHaveValue("Rami Khoury");
    await expect(page.getByLabel(t.phone)).toHaveValue("0599123456");
    await expect(page.getByLabel(t.password)).toHaveValue("");
  });
});

test("a request sent signed in opens the header's sign-in from the booking sheet", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The sheet is the phone's");
  await page.goto(`/en/dev/book?${picks}`);
  await page.evaluate(() =>
    sessionStorage.setItem(
      "glitch.unanswered-booking",
      JSON.stringify({
        key: crypto.randomUUID(),
        at: Date.now(),
        choice: { stationIds: ["pc-01"], startsAt: "a", endsAt: "b", controllers: null },
      }),
    ),
  );
  await page.getByRole("button", { name: en.book.continue }).click();
  const sheet = page.getByRole("dialog");
  await sheet.locator("footer button").last().click();
  const offer = sheet.getByRole("button", { name: en.details.signup.signInTitle });
  await offer.click();
  await expect(page.getByRole("dialog")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(offer).toBeFocused();
});
