import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

/* The filters, the zones, the floor buttons and picking, on /dev/map as a phone and a desktop. */

const sizes = { phone: "w=358&h=498", desktop: "w=680&h=540" };
const isPhone = () => test.info().project.name === "phone";
const size = () => (isPhone() ? sizes.phone : sizes.desktop);

async function open(page: Page, query = "", locale = "en") {
  await page.goto(`/${locale}/dev/map?${size()}${query && `&${query}`}`);
  await expect(page.locator(".floor-map")).toBeVisible();
}

const radio = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const station = (page: Page, label: string) =>
  page.getByRole("button", { name: new RegExp(`^Station ${label},`) });
const zone = (page: Page, name: string) =>
  page.getByRole("button", { name: `Show ${name}`, exact: true });
const floor = (page: Page, name: string) =>
  page.getByRole("group", { name: "Show floors" }).getByRole("button", { name });
const query = (page: Page) => new URL(page.url()).search;
const world = (page: Page) => page.locator(".map-world");
const camera = (page: Page) => world(page).evaluate((element) => element.style.transform);

async function passesAxe(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

test("a filter lights its zones, keeps the address, and clears on a second press", async ({
  page,
}) => {
  await open(page);
  const whole = await camera(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  await radio(page, "PC").click();
  await radio(page, "VIP").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&d=pc&t=vip`);
  await expect(station(page, "15")).toBeEnabled();
  await expect(station(page, "01")).toBeDisabled();
  // Only a phone moves to the lit zones.
  if (isPhone()) await expect.poll(() => camera(page)).not.toBe(whole);
  else expect(await camera(page)).toBe(whole);
  await passesAxe(page);

  await radio(page, "PC").click();
  await radio(page, "VIP").click();
  await expect.poll(() => query(page)).toBe(`?${size()}`);
  await expect.poll(() => camera(page)).toBe(whole);
  expect(requests.filter((url) => url.includes("/dev/map"))).toEqual([]);
});

test("Racing greys out Regular and VIP and forgets the chosen one", async ({ page }) => {
  await open(page, "d=pc&t=vip&s=20");
  await radio(page, "Racing").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&d=race`);
  for (const name of ["Regular", "VIP"]) {
    await expect(radio(page, name)).toBeDisabled();
    await expect(radio(page, name)).not.toBeChecked();
  }
  await station(page, "R1").click();
  await expect(station(page, "R1")).toHaveAttribute("aria-pressed", "true");
  await passesAxe(page);
});

test("pressing R1 with only Regular on turns Racing on", async ({ page }) => {
  await open(page, "t=regular&s=01");
  await station(page, "R1").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&s=R1&d=race`);
  await expect(radio(page, "Racing")).toBeChecked();
});

test("a pressed zone moves the map in, and free stations can be picked", async ({ page }) => {
  await open(page);
  await zone(page, "VIP 1").click();
  await expect(radio(page, "PC")).toBeChecked();
  await expect(radio(page, "VIP")).toBeChecked();
  await station(page, "20").click();
  await station(page, "15").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&d=pc&t=vip&s=20,15`);
  await expect(station(page, "17")).toBeDisabled(); // booked
  await station(page, "20").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&d=pc&t=vip&s=15`);
  await passesAxe(page);
});

test("a full address survives a reload, and later changes leave the rest of it", async ({
  page,
}) => {
  const rest = "day=2026-11-19&at=20:00&len=120";
  await open(page, `d=pc&t=regular&s=01,02&${rest}`);
  await page.reload();
  await expect(radio(page, "PC")).toBeChecked();
  await expect(radio(page, "Regular")).toBeChecked();
  for (const label of ["01", "02"]) {
    await expect(station(page, label)).toHaveAttribute("aria-pressed", "true");
  }
  await station(page, "05").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&d=pc&t=regular&s=01,02,05&${rest}`);
});

test("Back leaves the page, however much was changed on it", async ({ page }) => {
  await page.goto("/en/dev/tokens");
  await open(page);
  await radio(page, "PS5").click();
  await station(page, "P1").click();
  await radio(page, "PC").click();
  await expect.poll(() => query(page)).toContain("d=pc");
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/dev\/tokens$/);
});

test("the floor buttons of a phone move the camera and leave the filters", async ({ page }) => {
  test.skip(!isPhone(), "A desktop has no floor buttons.");
  await open(page);
  const whole = await camera(page);
  await expect(floor(page, "Whole center")).toHaveAttribute("aria-pressed", "true");
  await floor(page, "Floor 1").click();
  await expect(floor(page, "Floor 1")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => camera(page)).not.toBe(whole);
  await passesAxe(page);

  await radio(page, "PC").click();
  // On the lit zones no floor button is pressed.
  await expect(page.locator('[data-floors] [aria-pressed="true"]')).toHaveCount(0);
  await station(page, "01").click();
  await floor(page, "Whole center").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&d=pc&s=01&floor=all`);
  await expect.poll(() => camera(page)).toBe(whole);
  await expect(radio(page, "PC")).toBeChecked();
  // Too small to press from here: the zone is pressed first.
  await expect(station(page, "01")).toBeDisabled();
  await floor(page, "Floor 0").click();
  await expect.poll(() => query(page)).toBe(`?${size()}&d=pc&s=01&floor=0`);
  await passesAxe(page);
});

test("a keyboard works the filters, the zones and the floors", async ({ page }) => {
  await open(page);
  await radio(page, "PC").focus();
  await page.keyboard.press("Enter");
  await expect(radio(page, "PC")).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(radio(page, "PC")).not.toBeChecked();

  await zone(page, "PC").focus();
  await page.keyboard.press("Enter");
  await expect(radio(page, "PC")).toBeChecked();
  if (!isPhone()) return;
  // The zone switched itself off: the focus went on to its first station.
  await expect(station(page, "01")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(station(page, "01")).toHaveAttribute("aria-pressed", "true");
  await floor(page, "Floor 0").focus();
  await page.keyboard.press("Space");
  await expect(floor(page, "Floor 0")).toHaveAttribute("aria-pressed", "true");
});

test("the camera moves as in the design, and not at all for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  await expect(world(page)).toHaveCSS("transition-property", "transform");
  await expect(world(page)).toHaveCSS("transition-duration", "0.56s");
  await expect(world(page)).toHaveCSS(
    "transition-timing-function",
    "cubic-bezier(0.32, 0.72, 0, 1)",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(world(page)).toHaveCSS("transition-property", "none");
  await expect(page.locator(".map-station").first()).toHaveCSS("transition-property", "none");
});

test("in Arabic the filters and floor buttons pass axe", async ({ page }) => {
  await open(page, "d=race&s=R1", "ar");
  await passesAxe(page);
});

test("at 320px the filters take two rows, and a floor button takes 44px", async ({ page }) => {
  test.skip(!isPhone(), "About a small phone.");
  await page.setViewportSize({ width: 320, height: 640 });
  for (const locale of ["ar", "en"]) {
    await page.goto(`/${locale}/dev/map?w=288&h=400`);
    await expect(page.locator(".floor-map")).toBeVisible();
    const bars = page.locator("[data-filters] > fieldset");
    const [device, tier] = [await bars.nth(0).boundingBox(), await bars.nth(1).boundingBox()];
    expect(tier?.y).toBeGreaterThan(device?.y ?? 0);
    for (const bar of [device, tier]) expect(bar?.width).toBeCloseTo(288, 0);
    // 40px drawn; the press reaches 2px further up and down.
    const isHit = await page
      .locator("[data-floors] button")
      .first()
      .evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return [y - 1.5, y + height + 1.5].every(
          (edge) => document.elementFromPoint(x + width / 2, edge) === button,
        );
      });
    expect(isHit).toBe(true);
  }
});
