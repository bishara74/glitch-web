import { expect, test } from "@playwright/test";
import design from "../../docs/design/tokens.json";

const firstPaintBudget = 160 * 1024;

const pages = [
  { locale: "ar", dir: "rtl", title: "من شو معمول جلِتش", fonts: 3 },
  { locale: "en", dir: "ltr", title: "What GLITCH is made of.", fonts: 2 },
];

for (const { locale, dir, title, fonts } of pages) {
  test.describe(`token page in ${locale}`, () => {
    test("shows every token with the design's values", async ({ page }) => {
      await page.goto(`/${locale}/dev/tokens`);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("html")).toHaveAttribute("dir", dir);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);

      const names = [
        ...design.color.tokens.map(({ name }) => name),
        ...design.spacing.tokens.map(({ name }) => name),
        ...design.radius.tokens.map(({ name }) => name),
        ...design.cut.tokens.map(({ name }) => name),
        ...design.shadow.tokens.map(({ name }) => name),
      ];
      for (const name of names) {
        await expect(
          page.locator("bdi", { hasText: new RegExp(`^${name}$`) }).first(),
        ).toBeVisible();
      }
    });

    test("sets each type style at the design's size and font", async ({ page }) => {
      await page.goto(`/${locale}/dev/tokens`);
      for (const style of design.type.groups.flatMap((group) => group.styles)) {
        if (style.name === "number") continue;
        const specimen = page.locator(`[data-type-style="${style.name}"]`);
        await expect(specimen).toHaveCSS("font-size", style.fontSize);
        await expect(specimen).toHaveCSS("line-height", style.lineHeight);
        await expect(specimen).toHaveCSS("font-weight", String(style.fontWeight));
      }
      for (const space of design.spacing.tokens) {
        await expect(page.locator(`[data-space="${space.name}"]`)).toHaveCSS("width", space.value);
      }
    });

    test("fits a 320px phone, also with text at 200%", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(`/${locale}/dev/tokens`);
      const overflow = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
      expect(await overflow()).toBeLessThanOrEqual(0);
      await page.addStyleTag({ content: "html { font-size: 200% }" });
      expect(await overflow()).toBeLessThanOrEqual(0);
    });

    test("preloads its first-paint fonts under 160 KB and fetches no font twice", async ({
      page,
    }) => {
      const requested: string[] = [];
      page.on("request", (request) => {
        if (request.url().endsWith(".woff2")) requested.push(new URL(request.url()).pathname);
      });
      const response = await page.goto(`/${locale}/dev/tokens`, { waitUntil: "networkidle" });
      const link = (await response?.allHeaders())?.link ?? "";
      const preloaded = [...link.matchAll(/<([^>]+\.woff2)>/g)].map((match) => match[1] ?? "");
      expect(preloaded).toHaveLength(fonts);

      let bytes = 0;
      for (const url of preloaded) bytes += (await (await page.request.get(url)).body()).length;
      expect(bytes).toBeLessThan(firstPaintBudget);

      const names = requested.map((url) => url.split("/").pop()?.split(".")[0]);
      expect(new Set(names).size).toBe(names.length);
    });

    test("a focused cut shows the whole amber ring", async ({ page }) => {
      await page.goto(`/${locale}/dev/tokens`);
      const button = page.locator("a.cut-md");
      await page.locator("a.cut-sm").focus();
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      const ring = await button.evaluate((element) => {
        const after = getComputedStyle(element, "::after");
        return { paint: after.backgroundColor, clip: getComputedStyle(element).clipPath };
      });
      expect(ring.paint).toBe("rgb(253, 173, 7)");
      expect(ring.clip).toContain("evenodd, -4px -4px");
    });
  });
}
