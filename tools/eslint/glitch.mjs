/*
 * House rules for ESLint. Arabic pages run right to left, so class names say start and end, never
 * left and right; and nothing may switch off the browser's zoom.
 */

// Any variant in front (lg:, [&>a]:), then an optional "!" or "-", then the class itself.
const SIDED =
  "(?:^|\\s)(?:[^\\s]*:)?!?-?(?:(?:pl|pr|ml|mr|left|right)-(?:\\d|\\[|\\(|px|auto|full)|text-(?:left|right)(?![\\w-]))";

const sided = [`Literal[value=/${SIDED}/]`, `TemplateElement[value.raw=/${SIDED}/]`].map(
  (selector) => ({
    selector,
    message: "Use ps-, pe-, ms-, me-, start-, end-, text-start or text-end: Arabic is mirrored.",
  }),
);

const zoom = [
  "Property[key.name='maximumScale']",
  "Property[key.value='maximumScale']",
  "Property[key.name='userScalable'][value.value!=true]",
  "Property[key.value='userScalable'][value.value!=true]",
  "Literal[value=/maximum-scale|user-scalable\\s*=\\s*(?:no|0)/]",
  "TemplateElement[value.raw=/maximum-scale|user-scalable\\s*=\\s*(?:no|0)/]",
].map((selector) => ({ selector, message: "Readers must be able to zoom the page." }));

const files = ["src/**/*.{ts,tsx}"];
const tests = ["**/*.test.{ts,tsx}"];

/** @type {import("eslint").Linter.Config[]} */
export const glitchRules = [
  { files, ignores: tests, rules: { "no-restricted-syntax": ["error", ...sided, ...zoom] } },
  // The floor map is always left to right, like the building.
  {
    files: ["src/features/map/**/*.{ts,tsx}"],
    ignores: tests,
    rules: { "no-restricted-syntax": ["error", ...zoom] },
  },
];
