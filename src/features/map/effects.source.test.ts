import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sourceHtml } from "./testing";

/* Every movement of the design's map, held against src/styles/map.css: property, time, curve. */

interface Rule {
  /** The selectors, or the whole head of an at-rule. */
  head: string;
  body: string;
}

/** The rules of a stylesheet, one level deep. */
function rulesIn(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === "{" && depth++ === 0) open = at;
    if (text[at] === "}" && --depth === 0) {
      rules.push({ head: written(text.slice(start, open)), body: text.slice(open + 1, at) });
      start = at + 1;
    }
  }
  return rules;
}

/** A selector or head on one line. Its spaces count, except round commas and ">". */
function written(head: string): string {
  return head
    .replace(/\s+/g, " ")
    .replace(/ ?([,>]) ?/g, "$1")
    .trim();
}

/** One way to write the same value: 0.32 and .32, with or without spaces after commas. */
function tidy(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/ ?([,:;{}]) ?/g, "$1")
    .replace(/(?<![\d.])0\./g, ".")
    .trim();
}

/** A selector list, split at the commas outside brackets. */
function selectorsIn(head: string): string[] {
  return head.split(/,(?![^(]*\))/);
}

function declarations(body: string): [string, string][] {
  return tidy(body)
    .split(";")
    .filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)]);
}

/** The value a selector gets from the rules that name exactly it. */
function valueOf(rules: Rule[], selector: string, property: string): string | undefined {
  return rules
    .filter(({ head }) => selectorsIn(head).includes(written(selector)))
    .flatMap(({ body }) => declarations(body))
    .findLast(([name]) => name === property)?.[1];
}

const source = rulesIn(/<style>([\s\S]*?)<\/style>/.exec(sourceHtml)?.[1] ?? "");
const mapCss = rulesIn(readFileSync("src/styles/map.css", "utf8"));
const layer = mapCss.find(({ head }) => head === "@layer components");
const ours = rulesIn(layer?.body ?? "");

const reducedHead = "@media (prefers-reduced-motion: reduce)";
const reduced = rulesIn(ours.find(({ head }) => head === reducedHead)?.body ?? "");

const dot = '.map-tag[data-paint="playing"]>.map-tag-dot';
const poweredOn = ".map-station[data-powered] :is(.map-screen,.map-beam)";

describe("the map moves as the design's does", () => {
  it.each([
    [".gl-world", ".map-world", "transition"],
    [".gl-st", ".map-station", "transition"],
    [".gl-st svg *", ".map-station>svg *", "transition"],
    [".gl-zone", ".map-zone", "transition"],
    [".gl-decor", ".map-furniture", "transition"],
    [".gl-st:not(:disabled):active", ".map-station:enabled:active", "transform"],
    [".gl-brk", ".map-brackets", "transform-origin"],
    [".gl-bars span:nth-child(2)", ".map-bars>span:nth-child(2)", "animation-delay"],
    [".gl-bars span:nth-child(3)", ".map-bars>span:nth-child(3)", "animation-delay"],
  ])("%s as %s: %s", (theirs, mine, property) => {
    const value = valueOf(source, theirs, property);
    expect(value).toBeDefined();
    expect(valueOf(ours, mine, property)).toBe(value);
  });

  it.each([
    [".gl-bars span", ".map-bars>span", "gl-in", "map-bars-in"],
    [".gl-on", poweredOn, "gl-power", "map-power"],
    [".gl-brk", ".map-brackets", "gl-brk", "map-brackets-in"],
    [".gl-live", dot, "gl-live", "map-live"],
  ])("%s as %s, with the same frames", (theirs, mine, theirName, myName) => {
    const value = valueOf(source, theirs, "animation");
    expect(value).toContain(theirName);
    expect(valueOf(ours, mine, "animation")).toBe(value?.replace(theirName, myName));

    const frames = (rules: Rule[], name: string) =>
      rulesIn(rules.find(({ head }) => head === `@keyframes ${name}`)?.body ?? "").map(
        ({ head, body }) => [head.replace(/^0%$/, "from"), declarations(body)],
      );
    expect(frames(source, theirName)).not.toEqual([]);
    expect(frames(mapCss, myName)).toEqual(frames(source, theirName));
  });
});

describe("for readers who ask for less motion", () => {
  const stilled = (property: "transition" | "animation") =>
    ours
      .filter(({ head }) => !head.startsWith("@"))
      .filter(({ body }) =>
        declarations(body).some(([name]) => name === property || name === `${property}-delay`),
      )
      .flatMap(({ head }) => selectorsIn(head))
      // A delay alone rides on the animation of the selector without it.
      .map((selector) => selector.replace(/:nth-child\(\d\)$/, ""));

  it.each(["transition", "animation"] as const)("every %s of the map is off", (property) => {
    const moving = [...new Set(stilled(property))];
    expect(moving.length).toBeGreaterThan(3);
    for (const selector of moving) {
      expect(valueOf(reduced, selector, property), selector).toBe("none");
    }
  });
});
