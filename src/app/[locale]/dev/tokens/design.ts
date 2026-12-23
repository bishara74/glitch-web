import design from "../../../../../docs/design/tokens.json";

/*
 * The page prints the design file's own values and paints with the app's classes, so a wrong
 * class shows up next to the right number.
 */

type Theme = "night" | "day";

const BRAND = ["amber", "charcoal", "night", "metal", "white"];

export interface Colour {
  name: string;
  night: string;
  day: string;
}

/** Follows references such as "{charcoal}" to the colour they stand for. */
function resolve(value: string, theme: Theme): string {
  const reference = /^\{(.+)\}$/.exec(value)?.[1];
  if (!reference) return value;
  const target = design.color.tokens.find((token) => token.name === reference);
  if (!target) throw new Error(`tokens.json points at an unknown colour: ${reference}`);
  return resolve(target.value[theme], theme);
}

const colours: Colour[] = design.color.tokens.map(({ name, value }) => ({
  name,
  night: resolve(value.night, "night"),
  day: resolve(value.day, "day"),
}));

export const brandColours = colours.filter(({ name }) => BRAND.includes(name));
export const roleColours = colours.filter(({ name }) => !BRAND.includes(name));

export interface TypeStyle {
  name: string;
  sample: string;
  /** For example "Noto Kufi Arabic 700, 34/52". */
  spec: string;
}

function withWesternDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
}

function typeStyles(group: (typeof design.type.groups)[number]): TypeStyle[] {
  return group.styles.map((style) => {
    const stack = "family" in style && style.family ? style.family : group.family;
    const family = Object.entries(design.type.families).find(([name]) => name === stack)?.[1];
    const first = family?.split(",")[0]?.replaceAll('"', "") ?? stack;
    const weight = [style.fontWeight, "fontStyle" in style ? style.fontStyle : ""].join(" ").trim();
    const size = `${parseInt(style.fontSize, 10)}/${parseInt(style.lineHeight, 10)}`;
    return {
      name: style.name,
      sample: withWesternDigits(style.sample),
      spec: `${first} ${weight}, ${size}`,
    };
  });
}

const allStyles = design.type.groups.flatMap(typeStyles);

export const arabicStyles = allStyles.filter(({ name }) => name.endsWith("-ar"));
export const englishStyles = allStyles.filter(({ name }) => name.endsWith("-en"));
export const numberStyle = allStyles.filter(({ name }) => name === "number");

export const spacing = design.spacing.tokens;
export const radii = design.radius.tokens;
export const cuts = design.cut.tokens;
export const shadows = design.shadow.tokens;
