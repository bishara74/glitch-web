// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import design from "../../docs/design/tokens.json";
import { canvasStyles } from "../app/[locale]/dev/tokens/canvasStyles";
import { cssFor } from "./testing";

const css = readFileSync("src/styles/tokens.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every declaration inside the blocks that start with this selector. */
function block(selector: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, head = "", body = ""] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (head.trim() !== selector) continue;
    for (const [, name = "", value = ""] of body.matchAll(/(--[\w*-]+):\s*([^;]+);/g)) {
      found[name] = value;
    }
  }
  return found;
}

const theme = block("@theme static");
const root = block(":root");
const day = block('[data-theme="day"]');

/** Same colour or shadow, whatever the spacing, letter case or trailing zeros. */
function plain(value: string | undefined): string | undefined {
  return value
    ?.toLowerCase()
    .replace(/\s*,\s*/g, ",")
    .replace(/(\.\d*?)0+(?=\D|$)/g, "$1")
    .trim();
}

/** "{charcoal}" in the design file is var(--color-charcoal) here. */
function asCss(value: string): string {
  return value.replace(/^\{(.+)\}$/, "var(--color-$1)");
}

function inPixels(rem: string | undefined): string {
  return `${Number.parseFloat(rem ?? "") * 16}px`;
}

/** "28px" from "var(--type-headline)"; a bare line height stays bare. */
function pixels(value: string | undefined): string | undefined {
  const token = /^var\((.+)\)$/.exec(value ?? "")?.[1];
  const size = token ? root[token] : value;
  return size?.endsWith("rem") ? inPixels(size) : size;
}

/** What a type class sets on an Arabic or English page, from the CSS the app really builds. */
async function typeStyle(className: string, lang: "ar" | "en" = "ar") {
  const built = await cssFor([className]);
  const rule = built.split(`.${className} {`)[1]?.split(/\n {2}\}/)[0] ?? "";
  const [both = "", english = ""] = rule.split("&:where(:lang(en)) {");
  const set: Record<string, string> = {};
  for (const [, name = "", value = ""] of (lang === "en" ? both + english : both).matchAll(
    /([a-z-]+): ([^;]+);/g,
  )) {
    set[name] = value;
  }
  return {
    family: /^var\(--font-(.+)\)$/.exec(set["font-family"] ?? "")?.[1],
    size: pixels(set["font-size"]),
    leading: pixels(set["line-height"]),
    slant: set["font-style"],
    weight: set["font-weight"],
    tracking: set["letter-spacing"],
  };
}

describe("tokens.css equals docs/design/tokens.json", () => {
  it("has exactly the design's colours", () => {
    const names = Object.keys(theme).filter((name) => /^--color-[^*]/.test(name));
    expect(names).toEqual(design.color.tokens.map(({ name }) => `--color-${name}`));
  });

  it.each(design.color.tokens)("colour $name", ({ name, value }) => {
    const night = theme[`--color-${name}`];
    expect(plain(night)).toBe(plain(asCss(value.night)));
    expect(plain(day[`--color-${name}`] ?? night)).toBe(plain(asCss(value.day)));
  });

  it.each(design.shadow.tokens)("shadow $name", ({ name, value }) => {
    expect(theme[`--shadow-${name}`]).toBe(`var(--${name})`);
    expect(plain(root[`--${name}`])).toBe(plain(value.night));
    expect(plain(day[`--${name}`])).toBe(plain(value.day));
  });

  it.each(design.radius.tokens)("$name", ({ name, value }) => {
    expect(theme[`--${name}`]).toBe(value);
  });

  it.each(design.cut.tokens)("$name", ({ name, value }) => {
    expect(root[`--${name}`]).toBe(value);
  });

  it.each(design.spacing.tokens)("$name is p-N", ({ name, value }) => {
    const steps = Number(name.replace("space-", ""));
    expect(theme["--spacing"]).toBe("4px");
    expect(`${steps * 4}px`).toBe(value);
  });
});

describe("type styles equal docs/design/tokens.json", () => {
  const families = block("@theme inline static");
  const styles = design.type.groups.flatMap((group) =>
    group.styles.map((style) => ({
      ...style,
      family: "family" in style && style.family ? style.family : group.family,
      slant: "fontStyle" in style ? style.fontStyle : "normal",
      tracking: "letterSpacing" in style ? style.letterSpacing : "normal",
    })),
  );

  it.each(Object.entries(design.type.families))("font stack %s", (name, stack) => {
    const expected = stack.replace(/"([^"]+)"/g, (_, family: string) => {
      return `var(--font-${family.toLowerCase().replaceAll(" ", "-")})`;
    });
    // The headline typefaces have no ₪, so the canvas and the app add IBM Plex before the end.
    const plex = "var(--font-ibm-plex-sans-arabic)";
    const withShekel = expected.includes(plex)
      ? expected
      : expected.replace("sans-serif", `${plex}, sans-serif`);
    expect(families[`--font-${name}`]?.replace(/\s+/g, " ")).toBe(withShekel);
  });

  it.each(styles)("type-$name", async (style) => {
    expect(await typeStyle(`type-${style.name}`)).toEqual({
      family: style.family,
      size: style.fontSize,
      leading: style.lineHeight,
      slant: style.slant,
      weight: String(style.fontWeight),
      tracking: style.tracking,
    });
  });

  it.each(["display", "title", "ui", "small"])("type-%s follows the language", async (role) => {
    expect(await typeStyle(`type-${role}`, "ar")).toEqual(await typeStyle(`type-${role}-ar`));
    expect(await typeStyle(`type-${role}`, "en")).toEqual(await typeStyle(`type-${role}-en`));
  });

  it("never uses the font shorthand, which would beat a weight class beside it", () => {
    const rules = readFileSync("src/styles/type.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).toContain("font-weight:");
    expect(rules).not.toMatch(/(^|[\s;{])font\s*:/);
  });

  it("lets a weight or leading class beside it win", async () => {
    const built = await cssFor(["type-note", "type-ui", "font-semibold", "leading-none"]);
    const place = (name: string) => built.indexOf(`.${name} {`);
    for (const override of ["font-semibold", "leading-none"]) {
      expect(place(override)).toBeGreaterThan(place("type-note"));
      expect(place(override)).toBeGreaterThan(place("type-ui"));
    }
  });
});

describe("sizes from the canvas", () => {
  const canvas = ["Main-phone", "Desktop", "Map"]
    .map((name) => readFileSync(`docs/design/${name}.dc.html`, "utf8"))
    .join("\n");

  it("shows each one on the token page", () => {
    const fromDesign = design.type.groups.flatMap((group) => group.styles).map(({ name }) => name);
    const names = Object.keys(root)
      .map((name) => /^--type-(.+)$/.exec(name)?.[1] ?? "")
      .filter((name) => name && !/-leading(-en)?$/.test(name) && !fromDesign.includes(name));
    expect(names).toEqual(canvasStyles.map(({ name }) => name));
  });

  /* The canvas names its fonts F.h (headlines) and F.b (text), and slants headlines with F.hs. */
  const fonts = {
    ar: { headline: "ar-display", text: "ar-text", slant: "normal" },
    en: { headline: "display", text: "ui", slant: "italic" },
  };

  const cases = canvasStyles.flatMap((style) => [
    { ...style, lang: "ar" as const },
    { ...style, lang: "en" as const },
  ]);

  it.each(cases)("$className in $lang", async ({ name, className, size, sizeEn, source, lang }) => {
    expect(canvas).toContain(`font: ${source}`);
    if (!sizeEn) expect(source).toContain(` ${size} `.trimStart());

    const [expectedSize, expectedLeading] = ((lang === "en" && sizeEn) || size).split("/");
    // Seat chips stay in Chakra Petch in Arabic too, as on the phone (docs/DECISIONS.md).
    const chakra = source.includes("Chakra") || name === "number-chip-lg";
    const text = source.endsWith("{{F.h}}") ? fonts[lang].headline : fonts[lang].text;
    expect(await typeStyle(className, lang)).toEqual({
      family: chakra ? "ui" : text,
      size: expectedSize,
      leading: expectedLeading,
      slant: source.startsWith("{{F.hs}}") ? fonts[lang].slant : "normal",
      weight: /(?:^| )(\d{3}) /.exec(source)?.[1],
      tracking: name === "hero" && lang === "en" ? "-0.01em" : "normal",
    });
  });

  it("takes the desktop headline's line height from each language", () => {
    expect(canvas).toMatch(/hs: 'normal', hl: '1\.5'.*hs: 'italic', hl: '1'/);
  });
});

describe("nothing off-brand can be built", () => {
  const offBrand = [
    ...["bg-red-500", "text-gray-400", "bg-black", "border-zinc-800"],
    ...["rounded", "rounded-lg", "rounded-full", "rounded-t-full", "rounded-bl-full"],
    ...[
      "shadow",
      "shadow-md",
      "drop-shadow-lg",
      "text-shadow-sm",
      "text-shadow-md",
      "font-sans",
      "font-mono",
    ],
    ...["text-xs", "text-base", "text-lg", "md:text-2xl", "hover:bg-red-500", "md:shadow-lg"],
  ];

  it("ignores Tailwind's default colours, corners, shadows, fonts and sizes", async () => {
    expect(await cssFor(offBrand)).toBe(await cssFor([]));
  });

  it("builds the brand's own", async () => {
    const built = await cssFor(["bg-surface", "text-ink-muted", "rounded-1", "shadow-glow-zone"]);
    expect(built).toContain("background-color: var(--color-surface)");
    expect(built).toContain("color: var(--color-ink-muted)");
    expect(built).toContain("border-radius: var(--radius-1)");
    expect(built).toContain("--tw-shadow: var(--glow-zone)");
  });
});
