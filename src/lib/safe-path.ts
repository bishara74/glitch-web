const base = "http://site.invalid";

/**
 * Returns `value` when it is a path inside our own site, otherwise undefined.
 * For addresses that arrive from outside, such as `?next=` after signing in.
 */
export function safePath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 1000) return undefined;
  // Browsers read a backslash as a slash, and drop tabs and line breaks.
  if (!value.startsWith("/") || /[\\\s\p{Cc}]/u.test(value)) return undefined;
  if (!URL.canParse(value, base)) return undefined;

  const { origin, pathname, search, hash } = new URL(value, base);
  // The parsed path, because `/.//other.site` turns into `//other.site`. None of our own paths holds
  // an encoded slash, backslash or percent sign, which something on the way could decode.
  if (origin !== base || pathname.includes("//") || /%(2f|5c|25)/i.test(pathname)) return undefined;
  return pathname + search + hash;
}
