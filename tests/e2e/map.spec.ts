import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const phone = "w=358&h=498";
const desktop = "w=680&h=540";

/* The states that look different: idle, lit, spotlit, picked, one floor, and another day. */
const states = [
  ["the whole center on a phone", phone],
  ["the first floor", `${phone}&floor=1`],
  ["a lit zone with picks on a phone", `${phone}&d=pc&t=regular&s=01,02`],
  ["the VIP rooms on a desktop", `${desktop}&d=pc&t=vip&s=20,21,22`],
  ["a lit zone on a desktop", `${desktop}&d=ps5&t=regular&s=P1`],
  ["the lit racing zone on a phone", `${phone}&d=race`],
  ["the picked racing seat on a phone", `${phone}&d=race&s=R1`],
  ["the picked racing seat on a desktop", `${desktop}&d=race&s=R1`],
  ["the booked racing seat", `${desktop}&d=race&booked=R1`],
  ["the racing seat while somebody plays", `${desktop}&d=race&playing=R1`],
  ["another day", `${desktop}&d=ps5&t=vip&day=2026-11-22`],
];

for (const locale of ["ar", "en"]) {
  test.describe(`the map in ${locale}`, () => {
    for (const [name = "", address = ""] of states) {
      test(`${name} passes axe`, async ({ page }) => {
        await page.goto(`/${locale}/dev/map?${address}`);
        // The map streams in after the page, hidden until all of it is there.
        await expect(page.locator(".floor-map")).toBeVisible();
        await expect(page.locator(".map-station")).toHaveCount(42);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      });
    }
  });
}

test("a picked station, a free one and a taken one can be told apart by role and state", async ({
  page,
}) => {
  await page.goto(`/en/dev/map?${desktop}&d=pc&t=vip&s=20`);
  const picked = page.getByRole("button", { name: "Station 20, VIP 1, selected" });
  await expect(picked).toBeEnabled();
  await expect(picked).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Station 15, VIP 1, free" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Station 17, VIP 1, booked" })).toBeDisabled();
});

test("a dimmed zone shows its whole focus ring", async ({ page }) => {
  // VIP dims the most: 0.18, which would leave the ring at 1.4:1.
  await page.goto(`/en/dev/map?${desktop}&d=ps5&t=vip`);
  const zone = page.getByRole("button", { name: "Show VIP 1" });
  await expect(zone).toHaveCSS("opacity", "0.18");
  for (let presses = 0; presses < 6; presses++) {
    await page.keyboard.press("Tab");
    if (await zone.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(zone).toBeFocused();
  await expect(zone).toHaveCSS("opacity", "1");
  await expect(zone).toHaveCSS("outline-style", "solid");
  // In the map's own pixels: larger, to be 2px or more once the camera has scaled it down.
  const onScreen = await zone.evaluate((element) => {
    const world = element.closest(".map-world") as HTMLElement;
    const scale = Number(world.style.getPropertyValue("--map-scale"));
    return parseFloat(getComputedStyle(element).outlineWidth) * scale;
  });
  expect(onScreen).toBeGreaterThanOrEqual(2);
  await expect(zone).toHaveCSS("outline-color", "rgb(253, 173, 7)");
});
