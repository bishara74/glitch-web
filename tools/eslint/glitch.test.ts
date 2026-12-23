// @vitest-environment node
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import { glitchRules } from "./glitch.mjs";

const linter = new Linter();
const jsx: Linter.Config = {
  files: ["**/*.tsx"],
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
};

function problems(code: string, file = "src/ui/Box.tsx"): number {
  const found = linter.verify(code, [jsx, ...glitchRules], file);
  expect(found.filter(({ fatal }) => fatal)).toEqual([]);
  return found.length;
}

const classes = [
  ...["pl-4", "pr-4", "ml-auto", "mr-px", "left-0", "right-1/2", "text-left", "text-right"],
  ...["lg:pl-4", "hover:lg:mr-2", "-ml-2", "!pl-2", "md:-left-4", "[&>a]:pl-2", "rtl:right-0"],
  ...["left-[3px]", "pl-(--gap)", "flex gap-2 ml-4", "group-data-[on=true]:left-full"],
];

describe("left and right in class names", () => {
  it.each(classes)("refuses %s", (name) => {
    expect(problems(`<p className="${name}" />`)).toBe(1);
    expect(problems(`<p className={\`${name} \${more}\`} />`)).toBe(1);
  });

  it("allows them in the map only", () => {
    expect(problems('<p className="left-0" />', "src/features/map/Floor.tsx")).toBe(0);
  });

  it.each(["ps-4 me-2 start-0 -end-1 text-start", "html-5 copyright-2026", "text-left-over"])(
    "lets %s through",
    (name) => expect(problems(`<p className="${name}" />`)).toBe(0),
  );
});

describe("zoom", () => {
  it.each([
    "export const viewport = { userScalable: false }",
    'export const viewport = { userScalable: "no" }',
    "export const viewport = { maximumScale: 1 }",
    '<meta name="viewport" content="width=device-width, user-scalable=no" />',
    '<meta name="viewport" content="maximum-scale=1" />',
  ])("refuses %s, in the map too", (code) => {
    expect(problems(code)).toBe(1);
    expect(problems(code, "src/features/map/Floor.tsx")).toBe(1);
  });

  it("allows a viewport that zooms", () => {
    expect(problems("export const viewport = { initialScale: 1, userScalable: true }")).toBe(0);
  });
});
