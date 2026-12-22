/*
 * Finds what Tailwind cannot be told to leave out. offBrand.test.ts runs it over src/.
 */

const COLOUR = String.raw`(?:#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\()`;
const EDGE = "(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee))?";

const rules: [reason: string, pattern: RegExp][] = [
  // With any variant in front and any "!" around it.
  ["round corner", new RegExp(`\\brounded${EDGE}-full\\b`, "g")],
  ["arbitrary corner", new RegExp(`\\brounded${EDGE}-[[(][^\\s"'\`]*`, "g")],
  ["arbitrary text size", /\btext-\[(?:length:)?[\d.][^\s"'`]*/g],
  ["raw colour in a class", new RegExp(`\\[[^\\]\\s"'\`]*${COLOUR}[^\\s"'\`]*`, "gi")],
  [
    "raw colour in a class",
    /\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|accent|caret|decoration)-\[(?:color:)?[a-z]+\]/g,
  ],
  ["raw colour in a style", new RegExp(`["'\`]\\s*${COLOUR}|:\\s*${COLOUR}`, "gi")],
  [
    "token set outside tokens.css",
    /--(?:(?:color|radius|shadow|text-shadow|font|text|type|cut)-[\w-]+|spacing|glow-zone|sheet)["'`]?\]?\s*:/g,
  ],
];

/** Every off-brand piece of a source file, as "reason: text". */
export function offBrandIn(source: string): string[] {
  return rules.flatMap(([reason, pattern]) =>
    [...source.matchAll(pattern)].map((match) => `${reason}: ${match[0]}`),
  );
}
