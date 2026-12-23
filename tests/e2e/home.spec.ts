import { expect, test } from "@playwright/test";

test("home page loads in Arabic", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page).toHaveTitle(/GLITCH/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("only Arabic and English exist", async ({ page }) => {
  expect((await page.goto("/en"))?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  expect((await page.goto("/fr"))?.status()).toBe(404);
});
