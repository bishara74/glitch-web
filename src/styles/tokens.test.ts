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
    const built = await cssFor([`type-${style.name}`]);
    const rule = built.split(`.type-${style.name} {`)[1]?.split("}")[0] ?? "";
    const font = /font: (\w+) (\d+) ([\d.]+rem) \/ ([\d.]+rem) (.+);/.exec(rule);
    expect(font?.[1]).toBe(style.slant);
    expect(font?.[2]).toBe(String(style.fontWeight));
    expect(inPixels(font?.[3])).toBe(style.fontSize);
    expect(inPixels(font?.[4])).toBe(style.lineHeight);
    expect(font?.[5]).toBe(`var(--font-${style.family})`);
    expect(/letter-spacing: (.+);/.exec(rule)?.[1]).toBe(style.tracking);
  });

  it.each(["display", "title", "ui", "small"])("type-%s follows the language", async (role) => {
    const built = await cssFor([`type-${role}`, `type-${role}-ar`, `type-${role}-en`]);
    const fonts = [...built.matchAll(/([^\s{}][^{}\n]*) \{\s*font: ([^;]+);/g)].map((m) => [
      m[1],
      m[2],
    ]);
    const font = (selector: string) => fonts.find(([name]) => name === selector)?.[1];
    expect(font(`.type-${role}`)).toBe(font(`.type-${role}-ar`));
    expect(font("&:where(:lang(en))")).toBe(font(`.type-${role}-en`));
  });
});

describe("sizes from the canvas", () => {
  const canvas = ["Main-phone", "Desktop", "Map"]
    .map((name) => readFileSync(`docs/design/${name}.dc.html`, "utf8"))
    .join("\n");

  /** "28px/44px" from "1.75rem / 2.75rem"; a bare line height stays bare. */
  function pixels(value: string | undefined): string | undefined {
    return value
      ?.replace(/([\d.]+)rem/g, (_, size: string) => `${Number(size) * 16}px`)
      .replace(/\s/g, "");
  }

  it("shows each one on the token page", () => {
    const names = Object.keys(root).filter((name) => /^--type-/.test(name) && !/-en$/.test(name));
    expect(names).toEqual(canvasStyles.map(({ name }) => `--type-${name}`));
  });

  it.each(canvasStyles)("type-$name", async ({ name, className, size, sizeEn }) => {
    expect(pixels(root[`--type-${name}`])).toBe(size);
    expect(pixels(root[`--type-${name}-en`])).toBe(sizeEn);
    expect(await cssFor([className])).toContain(`var(--type-${name}) `);
    if (!sizeEn) expect(canvas).toContain(` ${size} `);
  });

  it("takes the desktop headline's line height from each language", () => {
    expect(canvas).toContain("700 40px/{{F.hl}}");
    expect(canvas).toMatch(/hl: '1\.5'.*hl: '1'/);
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
