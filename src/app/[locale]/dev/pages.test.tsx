import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const pages = readdirSync(__dirname, { recursive: true, encoding: "utf8" }).filter((file) =>
  /(^|[\\/])page\.tsx$/.test(file),
);

it.each(pages)("%s keeps its words and title off the live site", (file) => {
  const source = readFileSync(join(__dirname, file), "utf8");
  expect(source).toMatch(
    /export default (async )?function \w+\([^)]*\)[^{]*\{\s*closedOnLiveSite\(\);/,
  );
  expect(source).not.toMatch(/export const metadata/);
});

it("finds the dev pages", () => expect(pages.length).toBeGreaterThanOrEqual(2));
