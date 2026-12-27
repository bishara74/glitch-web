import { expect, type Page } from "@playwright/test";
import en from "../../../messages/en.json";

/**
 * Opens the booking page with one station picked and presses through to Book. For 3 seconds the
 * server may share a map read from before the test linked the station; the page then drops the
 * pick, at once or just after it shows, so both steps are tried again together.
 */
export async function bookThePick(page: Page, map: string): Promise<void> {
  const onward = page.getByRole("button", { name: en.book.continue, exact: true });
  const book = page.getByRole("button", { name: en.details.bookStation, exact: true });
  await expect(async () => {
    await page.goto(map);
    await onward.click({ timeout: 5_000 });
    await expect(book).toBeEnabled({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await book.click();
}
