// @vitest-environment node
import { readFileSync } from "node:fs";
import { createTranslator, type useTranslations } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { countOf } from "./format";

type Tree = { [key: string]: string | Tree };

function flat(tree: Tree, path = ""): Record<string, string> {
  return Object.assign(
    {},
    ...Object.entries(tree).map(([key, value]) =>
      typeof value === "string" ? { [path + key]: value } : flat(value, `${path}${key}.`),
    ),
  );
}

const arabic = flat(ar);
const english = flat(en);

/** The values a message asks for: {price}, {count, plural, …}. */
function values(message = ""): string[] {
  const names = [...message.matchAll(/\{(\w+)(?=[,}])/g)].map(([, name = ""]) => name);
  return [...new Set(names)].sort();
}

describe("the two message files", () => {
  it("have the same keys", () => {
    expect(Object.keys(english).sort()).toEqual(Object.keys(arabic).sort());
  });

  it.each(Object.keys(arabic))("%s has text and the same values in both", (key) => {
    expect(arabic[key]?.trim()).toBeTruthy();
    expect(english[key]?.trim()).toBeTruthy();
    // Arabic spells out one and two, so only the names have to match.
    expect(values(arabic[key])).toEqual(values(english[key]));
  });

  it("follow the owner's decisions", () => {
    const all = Object.values({ ...arabic, ...flat({ en }) }).join("\n");
    expect(all).not.toMatch(/facebook|estimate|whole room|تقدير|الغرفة كلها/i);
    expect(all).not.toMatch(/[٠-٩]/);
    expect(readFileSync("docs/OWNER-DECISIONS.md", "utf8")).toContain(ar.confirmed.cancelClosed);
  });

  it("have typed keys", () => {
    // Never runs: the type check fails if either line below stops being an error.
    const page = (t: ReturnType<typeof useTranslations<"days">>, all: typeof useTranslations) => {
      t("today");
      // @ts-expect-error -- not in the message files
      t("yesterday");
      // @ts-expect-error -- not in the message files
      all("nowhere");
    };
    expect(page).toBeTypeOf("function");
  });
});

describe("counts", () => {
  const inArabic = createTranslator({ locale: "ar", messages: ar, namespace: "counts" });
  const inEnglish = createTranslator({ locale: "en", messages: en, namespace: "counts" });

  it.each([
    [0, "ولا محطة", "no stations"],
    [1, "محطة وحدة", "1 station"],
    [2, "محطتين", "2 stations"],
    [3, "3 محطات", "3 stations"],
    [10, "10 محطات", "10 stations"],
    [11, "11 محطة", "11 stations"],
    [100, "100 محطة", "100 stations"],
  ])("%i stations", (count, arabicText, englishText) => {
    expect(inArabic("stations", countOf(count))).toBe(arabicText);
    expect(inEnglish("stations", countOf(count))).toBe(englishText);
  });

  it.each([
    [1, "جهاز وحدة", "ساعة"],
    [2, "جهازين", "ساعتين"],
    [3, "3 أجهزة", "3 ساعات"],
    [11, "11 جهاز", "11 ساعة"],
  ])("%i consoles and hours", (count, consoles, hours) => {
    expect(inArabic("consoles", countOf(count))).toBe(consoles);
    expect(inArabic("hours", countOf(count))).toBe(hours);
  });
});
