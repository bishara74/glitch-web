import { expect, type Page } from "@playwright/test";
import en from "../../../messages/en.json";

/**
 * Opens the booking page with a station picked, and presses Continue. For 3 seconds the page may
 * share a map read from before the test linked the station, and drop the pick.
 */
export async function continueWithPick(page: Page, map: string): Promise<void> {
  const onward = page.getByRole("button", { name: en.book.continue, exact: true });
  await expect(async () => {
    await page.goto(map);
    await expect(onward).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
  await onward.click();
}
