import type { z } from "zod";
import type { EndpointName } from "./schemas";

/** The lists whose entries stand on their own, so one that cannot be read may be left out. */
const lists: Partial<Record<EndpointName, string>> = {
  "machines/get-all": "Machines",
  "consoles/get-all": "Devices",
  "bookings/get-bookings": "Bookings",
};

/**
 * What is left of an answer without the entries that do not fit, so one odd device does not cost us
 * all the others. Null when something else is wrong too, or when nothing would be left.
 */
export function salvage(
  endpoint: EndpointName,
  schema: z.ZodType,
  body: unknown,
  issues: readonly z.core.$ZodIssue[],
): { data: unknown; leftOut: number } | null {
  const list = lists[endpoint];
  if (list === undefined || typeof body !== "object" || body === null) return null;
  const entries: unknown = Reflect.get(body, list);
  if (!Array.isArray(entries)) return null;

  const odd = new Set(issues.map(({ path }) => (path[0] === list ? path[1] : undefined)));
  if (odd.has(undefined) || odd.size >= entries.length) return null;
  const rest = entries.filter((_entry, index) => !odd.has(index));
  const parsed = schema.safeParse({ ...body, [list]: rest });
  return parsed.success ? { data: parsed.data, leftOut: odd.size } : null;
}
