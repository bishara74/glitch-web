import { expect, test } from "@playwright/test";
import design from "../../docs/design/tokens.json";
import { missingRingSides } from "./helpers/cutRing";
import { lostText, useDoubleText } from "./helpers/text";

const firstPaintBudget = 160 * 1024;

const pages = [
  { locale: "ar", dir: "rtl", title: "من شو معمول جلِتش", fonts: 3 },
  { locale: "en", dir: "ltr", title: "What GLITCH is made of.", fonts: 3 },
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

    test("loses no text on a 320px phone, also at 200%", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(`/${locale}/dev/tokens`);
      expect(await lostText(page)).toEqual([]);
      await useDoubleText(page);
      expect(await lostText(page)).toEqual([]);
      const sideways = await page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement;
        return scrollWidth - clientWidth;
      });
      expect(sideways).toBeLessThanOrEqual(0);
    });

    test("draws every type style, ₪ included, in a brand font", async ({ page }) => {
      await page.goto(`/${locale}/dev/tokens`);
      const styles = await page.evaluate(async () => {
        const names = [...document.querySelectorAll("bdi")]
          .map((element) => element.textContent)
          .filter((text) => /^type-/.test(text));
        const roles = ["type-display", "type-title", "type-ui", "type-small"];
        const box = document.createElement("div");
        box.id = "shekel";
        for (const name of [...roles, ...names]) {
          const line = document.createElement("p");
          line.className = name;
          line.textContent = "₪24 محطة Book";
          box.append(line);
        }
        document.body.append(box);
        await document.fonts.ready;
        return [...box.children].map((line) => line.className);
      });
      expect(styles.length).toBeGreaterThan(20);

      const devtools = await page.context().newCDPSession(page);
      await devtools.send("DOM.enable");
      await devtools.send("CSS.enable");
      const { root } = await devtools.send("DOM.getDocument");
      const { nodeIds } = await devtools.send("DOM.querySelectorAll", {
        nodeId: root.nodeId,
        selector: "#shekel > p",
      });
      const fallbacks: string[] = [];
      for (const [index, nodeId] of nodeIds.entries()) {
        const { fonts: used } = await devtools.send("CSS.getPlatformFontsForNode", { nodeId });
        expect(used.length).toBeGreaterThan(0);
        for (const font of used) {
          if (!font.isCustomFont) fallbacks.push(`${styles[index]}: ${font.familyName}`);
        }
      }
      expect(fallbacks).toEqual([]);
    });

    test("a weight class beside a type style wins", async ({ page }) => {
      await page.goto(`/${locale}/dev/tokens`);
      const label = page.locator("label.type-note.font-semibold");
      await expect(label).toHaveCSS("font-size", "14px");
      await expect(label).toHaveCSS("font-weight", "600");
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

    for (const { name, value } of design.cut.tokens) {
      const cut = Number.parseInt(value, 10);

      test(`${name} is cut at the bottom left and keeps its whole focus ring`, async ({ page }) => {
        await page.goto(`/${locale}/dev/tokens`);
        const link = page.locator(`a.${name}`);
        await expect(link).toHaveCSS(
          "clip-path",
          `polygon(${cut}px 100%, 0px calc(100% - ${cut}px), 0px 0px, 100% 0px, 100% 100%)`,
        );
        expect(await missingRingSides(link, cut)).not.toEqual([]);

        // A key press first, so the browser treats the focus as the keyboard's.
        await page.keyboard.press("Tab");
        await link.focus();
        expect(await missingRingSides(link, cut)).toEqual([]);
      });
    }

    test("a cut box shows the whole ring for the input inside it", async ({ page }) => {
      await page.goto(`/${locale}/dev/tokens`);
      const box = page.locator("[data-cut-field]");
      expect(await missingRingSides(box, 10)).not.toEqual([]);
      await page.getByRole("textbox").focus();
      expect(await missingRingSides(box, 10)).toEqual([]);
      await expect(page.getByRole("textbox")).toHaveCSS("outline-style", "none");
    });
  });
}
