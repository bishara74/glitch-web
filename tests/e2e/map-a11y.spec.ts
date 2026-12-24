import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

/*
 * The floor map for a keyboard and a screen reader (docs/ACCESSIBILITY.md). Each test sets its own
 * window, so one project runs them.
 */

test.skip(({ viewport }) => (viewport?.width ?? 0) < 1000, "Sizes are set by each test.");

const sizes = {
  390: { window: { width: 390, height: 844 }, map: "w=358&h=498" },
  320: { window: { width: 320, height: 640 }, map: "w=288&h=400" },
  1440: { window: { width: 1440, height: 900 }, map: "w=680&h=540" },
} as const;
type Width = keyof typeof sizes;

async function open(page: Page, width: Width, query = "", locale = "en") {
  await page.setViewportSize(sizes[width].window);
  await page.goto(`/${locale}/dev/map?${sizes[width].map}${query && `&${query}`}`);
  await expect(page.locator(".floor-map")).toBeVisible();
  // Until React has taken over, the browser treats the unchosen filters differently for Tab.
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() =>
    Object.keys(document.querySelector(".map-station") ?? {}).some((key) =>
      key.startsWith("__react"),
    ),
  );
}

/** The names of what Tab goes through, from the top of the page to its end. */
async function tabStops(page: Page): Promise<string[]> {
  const names: string[] = [];
  for (let presses = 0; presses < 70; presses++) {
    await page.keyboard.press("Tab");
    const name = await page.evaluate(() => {
      const held = document.activeElement;
      if (!held?.closest("main")) return null;
      return (
        held.getAttribute("aria-label") ?? held.closest("label")?.textContent ?? held.textContent
      );
    });
    if (name === null) break;
    names.push(name);
  }
  return names;
}

const zoneNames = ["PS5", "Racing", "VIP 1", "PC", "VIP 2", "VIP PS5 1", "VIP PS5 2"];
const zones = zoneNames.map((name) => `Show ${name}`);
const floors = ["Whole center", "Floor 0", "Floor 1"];
const labels = (names: string[]) => names.map((name) => name.split(",")[0]);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

for (const locale of ["ar", "en"]) {
  test(`every zone, station and unbooked thing has its name in ${locale}`, async ({ page }) => {
    await open(page, 1440, "", locale);
    const map = page.locator(".floor-map");
    await expect(map.getByRole("button")).toHaveCount(7 + 42);
    await expect(map).toMatchAriaSnapshot({ name: `map-${locale}.aria.yml` });
  });
}

test("Tab goes through the filters, the zones and then the floors", async ({ page }) => {
  await open(page, 390);
  expect(await tabStops(page)).toEqual(["PC", "Regular", ...zones, ...floors]);
});

test("Tab goes through the stations of a lit zone by number", async ({ page }) => {
  await open(page, 390, "d=pc&t=regular");
  const stops = labels(await tabStops(page));
  const free = ["01", "02", "05", "06", "07", "08", "10", "13", "14"];
  expect(stops).toEqual(["PC", "Regular", ...free.map((label) => `Station ${label}`), ...floors]);
});

test("a zone off the screen takes no focus", async ({ page }) => {
  await open(page, 390, "floor=1");
  expect(await tabStops(page)).toEqual(["PC", "Regular", ...zones.slice(5), ...floors]);
  await open(page, 390, "floor=0");
  expect(await tabStops(page)).toEqual(["PC", "Regular", ...zones.slice(0, 5), ...floors]);
});

test("a taken station is found, passed by and can't be pressed", async ({ page }) => {
  await open(page, 1440, "d=pc&t=vip");
  const taken = button(page, "Station 17, VIP 1, booked");
  await expect(taken).toHaveAttribute("aria-disabled", "true");
  await expect(taken).toHaveAttribute("tabindex", "-1");
  const address = page.url();
  await taken.click({ force: true });
  await taken.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(taken).toHaveAttribute("aria-pressed", "false");
  expect(page.url()).toBe(address);
  expect(labels(await tabStops(page))).not.toContain("Station 17");
});

test("Enter and Space pick a station and give it back", async ({ page }) => {
  await open(page, 1440, "d=pc&t=vip");
  const station = page.getByRole("button", { name: /^Station 20,/ });
  await station.focus();
  for (const [key, pressed] of [
    ["Enter", "true"],
    ["Space", "false"],
  ] as const) {
    await page.keyboard.press(key);
    await expect(station).toHaveAttribute("aria-pressed", pressed);
    await expect(station).toBeFocused();
  }
});

test("a station that others take keeps the keyboard", async ({ page }) => {
  await open(page, 1440, "d=pc&t=vip&s=20");
  await button(page, "Station 20, VIP 1, selected").focus();
  // The page's data changes without the page being left, as the live feed will do it.
  await page.evaluate(() => {
    const { next } = window as unknown as { next: { router: { replace(url: string): void } } };
    next.router.replace(`${location.pathname}${location.search}&playing=20`);
  });
  const taken = button(page, "Station 20, VIP 1, playing now");
  await expect(taken).toBeFocused();
  await expect(taken).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAttribute("aria-label", /^Station 21,/);
});

const states = [
  ["the overview", ""],
  ["a floor", "floor=1"],
  ["a lit zone", "d=pc&t=vip"],
  ["picks", "d=pc&t=vip&s=20,21,22"],
  ["taken stations", "d=ps5&booked=P1,P7&playing=P3"],
] as const;

for (const locale of ["ar", "en"]) {
  for (const width of [390, 320, 1440] as const) {
    test(`axe finds nothing in ${locale} at ${width}px`, async ({ page }) => {
      for (const [state, query] of states) {
        await open(page, width, query, locale);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations, state).toEqual([]);
      }
    });
  }
}

/** For each stop of the keyboard on the map: the ring's width on the screen, and how much is cut. */
async function rings(page: Page) {
  const found: { name: string; width: number; cut: number }[] = [];
  for (let presses = 0; presses < 70; presses++) {
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const held = document.activeElement;
      const map = held?.closest(".floor-map");
      if (!held || !map) return held?.closest("main") ? undefined : null;
      const style = getComputedStyle(held);
      const scale = Number(
        getComputedStyle(held.closest(".map-world") as Element).getPropertyValue("--map-scale"),
      );
      const reach = (parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)) * scale;
      const box = held.getBoundingClientRect();
      const window_ = map.getBoundingClientRect();
      const isClipped = getComputedStyle(map).overflow !== "visible";
      const cut = Math.max(
        window_.left - (box.left - reach),
        window_.top - (box.top - reach),
        box.right + reach - window_.right,
        box.bottom + reach - window_.bottom,
      );
      return {
        name: held.getAttribute("aria-label") ?? "",
        width: style.outlineStyle === "solid" ? parseFloat(style.outlineWidth) * scale : 0,
        cut: isClipped ? cut : 0,
      };
    });
    if (ring === null) break;
    if (ring) found.push(ring);
  }
  return found;
}

test("the focus ring is 2px on the screen at every zoom, and never cut off", async ({ page }) => {
  // The camera's move is over at once.
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 320, 1440] as const) {
    for (const query of ["", "floor=0", "floor=1", "d=pc&t=vip", "d=ps5", "d=race", "t=regular"]) {
      await open(page, width, query);
      const found = await rings(page);
      expect(found.length, `${width} ${query}`).toBeGreaterThan(0);
      for (const ring of found) {
        const where = `${width} ${query} ${ring.name}`;
        expect(ring.width, where).toBeGreaterThanOrEqual(2);
        expect(ring.cut, where).toBeLessThanOrEqual(0.5);
      }
    }
  }
});

test("a station takes presses 4px round it, and never over its neighbour", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, 390, "d=pc&t=regular");
  const result = await page.evaluate(() => {
    const stations = [...document.querySelectorAll(".map-station[data-reachable]")];
    const scale = Number(
      getComputedStyle(document.querySelector(".map-world") as Element).getPropertyValue(
        "--map-scale",
      ),
    );
    const owner = (x: number, y: number) =>
      document.elementFromPoint(x, y)?.closest(".map-station") ?? null;
    const stolen = stations.filter((station) => {
      const { left, right, top, bottom } = station.getBoundingClientRect();
      const points = [left + 1, right - 1].flatMap((x) =>
        [top + 1, bottom - 1].map((y) => [x, y] as const),
      );
      return points.some(([x, y]) => owner(x, y) !== station);
    });
    const first = stations[0] as Element;
    const box = first.getBoundingClientRect();
    return {
      stolen: stolen.length,
      above: owner(box.left + box.width / 2, box.top - 3 * scale) === first,
      smallest: Math.min(
        ...stations.flatMap((station) => {
          const { width, height } = station.getBoundingClientRect();
          return [width + 8 * scale, height + 8 * scale];
        }),
      ),
    };
  });
  expect(result.stolen).toBe(0);
  expect(result.above).toBe(true);
  expect(result.smallest).toBeGreaterThanOrEqual(44);
});

test("the browser's own zoom stays free", async ({ page }) => {
  await open(page, 390);
  const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
});

test("at 200% text no zone name lies under a number, nor a floor name on its plate", async ({
  page,
}) => {
  await open(page, 390);
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const overlaps = await page.evaluate(() => {
    const boxes = (selector: string) =>
      [...document.querySelectorAll(selector)].map((element) => element.getBoundingClientRect());
    const covered = boxes(".map-zone-name").concat(boxes(".map-floor"));
    const over = boxes(".map-number").concat(boxes(".map-plate"));
    const plates = boxes(".map-plate");
    return covered.filter((a, index) =>
      (index < 7 ? over.slice(0, -plates.length) : plates).some(
        (b) =>
          a.left < b.right - 0.5 &&
          b.left < a.right - 0.5 &&
          a.top < b.bottom - 0.5 &&
          b.top < a.bottom - 0.5,
      ),
    ).length;
  });
  expect(overlaps).toBe(0);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`high contrast, ${colorScheme}: focus and the chosen filter show`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme, reducedMotion: "reduce" });
    const ring = (name: string) =>
      button(page, name).evaluate((element) => {
        const { outlineStyle, outlineWidth, outlineColor, outlineOffset } =
          getComputedStyle(element);
        return [outlineStyle, outlineWidth, outlineColor, outlineOffset].join(" ");
      });
    // Lit, then spotlit.
    for (const [query, name] of [
      ["d=pc&t=regular", "Show PC"],
      ["d=pc&t=vip", "Show VIP 1"],
    ] as const) {
      await open(page, 1440, query);
      const before = await ring(name);
      for (let presses = 0; presses < 12; presses++) {
        await page.keyboard.press("Tab");
        if (await button(page, name).evaluate((zone) => zone === document.activeElement)) break;
      }
      await expect(button(page, name)).toBeFocused();
      expect(await ring(name), name).not.toBe(before);
    }

    await open(page, 390, "d=pc&floor=0");
    const fill = (element: Element) => getComputedStyle(element).backgroundColor;
    const choice = (name: string) => page.locator("label", { hasText: name }).evaluate(fill);
    expect(await choice("PC")).not.toBe(await choice("PS5"));
    const floor = (name: string) => button(page, name).evaluate(fill);
    expect(await floor("Floor 0")).not.toBe(await floor("Floor 1"));
  });
}
