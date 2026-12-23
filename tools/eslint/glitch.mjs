/*
 * House rules for ESLint. Arabic pages run right to left, so class names say start and end, never
 * left and right; and nothing may switch off the browser's zoom.
 */

const SIDED = [
  // Any variant in front (lg:, [&>a]:), then an optional "!" or "-", then the class itself.
  "(?:^|\\s)(?:[^\\s]*:)?!?-?(?:",
  [
    "(?:scroll-)?(?:pl|pr|ml|mr)-[\\w[(]",
    "(?:left|right)-(?:\\d|\\[|\\(|px|auto|full)",
    "(?:text|float|clear)-(?:left|right)(?![\\w-])",
    "border-[lr](?!\\w)",
    "rounded-(?:l|r|tl|tr|bl|br)(?!\\w)",
    "\\[(?:left|right|(?:scroll-)?(?:margin|padding)-(?:left|right)|border-(?:left|right))",
  ].join("|"),
  ")",
].join("");

// marginLeft, borderTopRightRadius and the like, only inside style={{ … }}.
const STYLE = "JSXAttribute[name.name='style'] Property";
const SIDED_STYLE =
  "^(?:left|right|(?:scroll)?(?:[mM]argin|[pP]adding)(?:Left|Right)|border(?:Left|Right|(?:Top|Bottom)(?:Left|Right)).*)$";

const sided = [
  `Literal[value=/${SIDED}/]`,
  `TemplateElement[value.raw=/${SIDED}/]`,
  `${STYLE}[key.name=/${SIDED_STYLE}/]`,
  `${STYLE}[key.value=/${SIDED_STYLE}/]`,
  `${STYLE}[key.name=/^(?:textAlign|float|clear)$/][value.value=/^(?:left|right)$/]`,
].map((selector) => ({
  selector,
  message:
    "Say start and end, not left and right: Arabic is mirrored. For example ps-, me-, start-, border-s, marginInlineStart.",
}));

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
