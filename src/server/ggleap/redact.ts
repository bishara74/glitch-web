import { isUuid, shownKeys } from "./field-names";
import type { LogDetail } from "./log";

const HIDDEN = "[hidden]";
/** No text in a log is longer, so the patterns below never meet a long one. */
const LONGEST_TEXT = 1000;
const DEEPEST = 6;
const MOST_ITEMS = 3;
const MOST_KEYS = 30;
/** In one answer altogether, so that a wide and deep one cannot hold up the server. */
const MOST_VALUES = 300;

/** Fields whose value may be logged, after `redactText`. Of all others only the type is. */
const safeKey =
  /^(ErrorCode|Message|PropertyName|State|Status|Type|Action|Start|StartLocal|EndLocal|End|Duration|StartDateTime|LastUpdate|UpdatedAt|FinishedAt|Deleted|Ended|Exists)$/;
const idKey = /Uuids?$/;
/** Our own fields that say nothing about a person. The other values of a request are hidden. */
const harmlessInput =
  /^(\w*Uuids?(\[\])?|Machines|SelectedMachines|Start|StartLocal|End|Date|Action|Reason|PaymentMethod|Color|Metadata|PaginationToken)$/;

const patterns: [RegExp, string | ((found: string) => string)][] = [
  [/eyJ[\w-]{1,2000}\.[\w-]{1,2000}(?:\.[\w-]{0,2000})?/g, HIDDEN],
  [/bearer\s{1,5}[^\s"',]{1,2000}/gi, HIDDEN],
  [/[^\s@"'<>]{1,64}(?:@|%40)[^\s@"'<>]{1,255}/gi, HIDDEN],
  // Nine digits or more, in any script, with whatever people put between them.
  [
    /(?:[+(]|%2B|%28){0,2}\p{Nd}(?:(?:[\s().,/_+\p{Pd}\p{Cf}]|%[0-9A-F]{2}){0,3}\p{Nd}){8,}/giu,
    lastThree,
  ],
];

function lastThree(phone: string): string {
  return `...${(phone.replace(/%[0-9A-F]{2}/gi, "").match(/\p{Nd}/gu) ?? []).slice(-3).join("")}`;
}

function urlEncoded(text: string): string[] {
  try {
    const encoded = encodeURIComponent(text);
    return [encoded, encoded.replaceAll("%20", "+")];
  } catch {
    return []; // Half of an emoji cannot be encoded.
  }
}

/** The ways one value can be written inside an answer. */
function spellings(value: string): string[] {
  const json = JSON.stringify(value).slice(1, -1);
  // .NET writes quotes, <, >, &, + and everything outside ASCII as \uXXXX.
  const dotNet = value
    .replaceAll("\\", "\\\\")
    .replace(
      /[^ -~]|["&'<>+`]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
  return [value, json, dotNet, ...urlEncoded(value)];
}

type Matcher = { pattern: RegExp; longest: number } | null;
const matchers = new WeakMap<readonly string[], Matcher>();

/** The values to hide wherever they turn up. Longest first, so none leaves a rest behind. */
function matcherFor(hide: readonly string[]): Matcher {
  const known = matchers.get(hide);
  if (known !== undefined) return known;
  const all = [...new Set(hide.filter(Boolean).flatMap(spellings))];
  all.sort((a, b) => b.length - a.length);
  const escaped = all.map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const matcher =
    all.length === 0
      ? null
      : { pattern: new RegExp(escaped.join("|"), "gi"), longest: all[0]?.length ?? 0 };
  matchers.set(hide, matcher);
  return matcher;
}

/** Hides `hide` in the first LONGEST_TEXT characters. A value across the cut goes completely. */
function hideAndCut(text: string, hide: readonly string[]): string {
  const known = matcherFor(hide);
  if (!known) return text.slice(0, LONGEST_TEXT);
  let safe = "";
  let from = 0;
  for (const found of text.slice(0, LONGEST_TEXT + known.longest).matchAll(known.pattern)) {
    if (found.index >= LONGEST_TEXT) break;
    safe += text.slice(from, found.index) + HIDDEN;
    from = found.index + found[0].length;
  }
  return safe + text.slice(from, Math.max(from, LONGEST_TEXT));
}

/** Takes off the word at the cut, and a number before it: they may be half a secret. */
function withoutBrokenEnd(text: string): string {
  let end = text.length;
  while (end > 0 && !/\s/.test(text.charAt(end - 1))) end -= 1;
  while (end > 0 && /[\s().,/_+\p{Nd}\p{Pd}\p{Cf}]/u.test(text.charAt(end - 1))) end -= 1;
  return `${text.slice(0, end)} [cut]`;
}

/**
 * Text that is safe to log or to show staff. `hide` comes from `privateValues`. Pass the same
 * array for all texts of one answer, so that its pattern is made once.
 */
export function redactText(text: string, hide: readonly string[] = []): string {
  try {
    const start = hideAndCut(text, hide);
    const whole = text.length > LONGEST_TEXT ? withoutBrokenEnd(start) : start;
    return patterns.reduce(
      (left, [pattern, by]) =>
        typeof by === "string" ? left.replace(pattern, by) : left.replace(pattern, by),
      whole,
    );
  } catch {
    return HIDDEN; // The values to hide are too long for one pattern.
  }
}

/** Where in an answer something is wrong. A key that may be data is left out. */
export const safePath = (path: readonly PropertyKey[]): string =>
  path
    .map((part) => (typeof part === "string" && !shownKeys([])(part) ? "<key>" : String(part)))
    .join(".");

/**
 * What a log may show of an answer: its shape, and the values of a few harmless fields. ggLeap can
 * add a field at any time, so a field we do not know counts as private.
 */
export function describeBody(value: unknown, hide: readonly string[] = []): LogDetail {
  let left = MOST_VALUES;

  function describeText(text: string, key: string): string {
    if (idKey.test(key)) return isUuid(text) ? text : "<text>";
    return safeKey.test(key) ? redactText(text, hide) : "<text>";
  }

  function describe(item: unknown, key: string, depth: number): LogDetail {
    left -= 1;
    if (left < 0) return "<more>";
    if (item === null || item === undefined) return null;
    if (typeof item === "string") return describeText(item, key);
    if (typeof item === "boolean") return safeKey.test(key) ? item : "<boolean>";
    if (typeof item === "number") {
      return safeKey.test(key) ? redactText(String(item), hide) : "<number>";
    }
    if (typeof item !== "object") return `<${typeof item}>`;
    if (depth >= DEEPEST) return "<deeper>";
    if (Array.isArray(item)) {
      const items = item.slice(0, MOST_ITEMS).map((one) => describe(one, key, depth + 1));
      return item.length > MOST_ITEMS ? [...items, `and ${item.length - MOST_ITEMS} more`] : items;
    }
    const keys = Object.keys(item);
    const isShown = shownKeys(keys);
    return Object.fromEntries(
      keys
        .slice(0, MOST_KEYS)
        .map((name, index) => [
          isUuid(name) ? name : isShown(name) ? redactText(name, hide) : `<key ${index + 1}>`,
          describe((item as Record<string, unknown>)[name], name, depth + 1),
        ]),
    );
  }
  return describe(value, "", 0);
}

/**
 * Everything in a request that is secret or about a person, so that an answer repeating it can be
 * cleaned. A full name also counts word by word.
 */
export function privateValues(input: unknown, key = ""): string[] {
  if (harmlessInput.test(key)) return [];
  if (typeof input === "string") {
    if (/password|token|otp/i.test(key)) return [input];
    const words = /name$/i.test(key) ? input.split(/\s+/) : [];
    // One letter would blank out every word that has it.
    return [input, ...words].filter((text) => text.trim().length > 1);
  }
  if (typeof input !== "object" || input === null) return [];
  if (Array.isArray(input)) return input.flatMap((item) => privateValues(item, key));
  return Object.entries(input).flatMap(([name, item]) => privateValues(item, name));
}
