import { expect, test } from "@playwright/test";
import { lostText } from "./helpers/text";

const at = (x: number, y: number) => `position: absolute; left: ${x}px; top: ${y}px;`;
const words = `<p style="${at(20, 20)} margin: 0">Station words</p>`;

const lost: Record<string, [html: string, problem: string]> = {
  "printed over other text from a 0×0 pin": [
    `${words}<div style="${at(20, 20)} width: 0; height: 0; white-space: nowrap">Pin</div>`,
    "overlap: Station words | Pin",
  ],
  "off the screen from a 0×0 pin": [
    `<div style="${at(-60, 20)} width: 0; height: 0; white-space: nowrap">Far pin</div>`,
    "off the screen: Far pin",
  ],
  "printed over other text under display: contents": [
    `${words}<div style="${at(20, 20)}"><span style="display: contents">Loose</span></div>`,
    "overlap: Station words | Loose",
  ],
  "printed over other text inside a display: contents wrapper": [
    `${words}<div style="${at(20, 20)}"><div style="display: contents"><b>Bold</b></div></div>`,
    "overlap: Station words | Bold",
  ],
  "off the screen under display: contents": [
    `<div style="${at(-60, 20)}"><span style="display: contents">Far loose</span></div>`,
    "off the screen: Far loose",
  ],
};

for (const [name, [html, problem]] of Object.entries(lost)) {
  test(`the text check sees text ${name}`, async ({ page }) => {
    await page.setContent(`<!doctype html><body>${html}`);
    expect(await lostText(page)).toContain(problem);
  });
}

test("the text check leaves out text for screen readers only", async ({ page }) => {
  await page.goto("/en/dev/ui");
  await page.evaluate(
    (html) => (document.body.innerHTML = html),
    [words, `<div style="${at(20, 20)}"><span class="sr-only">Read out only</span></div>`].join(""),
  );
  await expect(page.locator(".sr-only")).toHaveCSS("width", "1px");
  expect(await lostText(page)).toEqual([]);
});
