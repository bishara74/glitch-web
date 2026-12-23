import type { LogDetail } from "./log";

const HIDDEN = "[hidden]";
/** No text in a log is longer, so the patterns below never meet a long one. */
const LONGEST_TEXT = 1000;
const DEEPEST = 6;
const MOST_ITEMS = 3;
const MOST_KEYS = 30;

/** Fields whose value may be logged, after `redactText`. Of all others only the type is. */
const safeKey =
  /^(\w*Uuids?|ErrorCode|Message|PropertyName|State|Status|Type|Action|Start|StartLocal|EndLocal|End|Duration|StartDateTime|LastUpdate|UpdatedAt|FinishedAt|Deleted|Ended|Exists)$/;
/** Our own fields that say nothing about a person. The other values of a request are hidden. */
const harmlessInput =
  /^(\w*Uuids?(\[\])?|Machines|SelectedMachines|Start|StartLocal|End|Date|Action|Reason|PaymentMethod|Color|Metadata|PaginationToken)$/;
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const patterns: [RegExp, string | ((found: string) => string)][] = [
  [/eyJ[\w-]{1,2000}\.[\w-]{1,2000}(?:\.[\w-]{0,2000})?/g, HIDDEN],
  [/bearer\s{1,5}[^\s"',]{1,2000}/gi, HIDDEN],
  [/[^\s@"'<>]{1,64}@[^\s@"'<>]{1,255}/g, HIDDEN],
  // Nine digits or more, in any script, with whatever people put between them.
  [/[+(]{0,2}\p{Nd}(?:[\s().,/_\p{Pd}\p{Cf}]{0,3}\p{Nd}){8,}/gu, lastThree],
];

function lastThree(phone: string): string {
  return `...${(phone.match(/\p{Nd}/gu) ?? []).slice(-3).join("")}`;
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

/** The values to hide wherever they turn up. Longest first, so none leaves a rest behind. */
function matcher(hide: readonly string[]): RegExp | undefined {
  const all = [...new Set(hide.filter(Boolean).flatMap(spellings))];
  if (all.length === 0) return undefined;
  const escaped = all
    .sort((a, b) => b.length - a.length)
    .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(escaped.join("|"), "gi");
}

/** Hides `hide` in the first LONGEST_TEXT characters. A value across the cut goes completely. */
function hideAndCut(text: string, hide: readonly string[]): string {
  const known = matcher(hide);
  if (!known) return text.slice(0, LONGEST_TEXT);
  const longest = Math.max(...hide.flatMap(spellings).map((value) => value.length));
  let safe = "";
  let from = 0;
  for (const found of text.slice(0, LONGEST_TEXT + longest).matchAll(known)) {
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

/** Text that is safe to log or to show staff. `hide` comes from `privateValues`. */
export function redactText(text: string, hide: readonly string[] = []): string {
  const start = hideAndCut(text, hide);
  const whole = text.length > LONGEST_TEXT ? withoutBrokenEnd(start) : start;
  return patterns.reduce(
    (left, [pattern, by]) =>
      typeof by === "string" ? left.replace(pattern, by) : left.replace(pattern, by),
    whole,
  );
}

/**
 * What a log may show of an answer: its shape, and the values of a few harmless fields. ggLeap can
 * add a field at any time, so a field we do not know counts as private.
 */
export function describeBody(value: unknown, hide: readonly string[] = []): LogDetail {
  function describe(item: unknown, isSafe: boolean, depth: number): LogDetail {
    if (item === null || item === undefined) return null;
    if (typeof item === "string") {
      if (!isSafe) return "<text>";
      return uuid.test(item) ? item : redactText(item, hide);
    }
    if (typeof item === "boolean") return isSafe ? item : "<boolean>";
    if (typeof item === "number") return isSafe ? redactText(String(item), hide) : "<number>";
    if (depth >= DEEPEST) return "<deeper>";
    if (Array.isArray(item)) {
      const items = item.slice(0, MOST_ITEMS).map((one) => describe(one, isSafe, depth + 1));
      return item.length > MOST_ITEMS ? [...items, `and ${item.length - MOST_ITEMS} more`] : items;
    }
    if (typeof item !== "object") return `<${typeof item}>`;
    const entries = Object.entries(item).slice(0, MOST_KEYS);
    return Object.fromEntries(
      entries.map(([key, one]: [string, unknown]) => [
        uuid.test(key) ? key : redactText(key, hide),
        describe(one, safeKey.test(key), depth + 1),
      ]),
    );
  }
  return describe(value, false, 0);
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
