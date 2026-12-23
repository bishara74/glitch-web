import { z } from "zod";
import { endpoints, errorResponseSchema } from "./schemas";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const looksLikeName = /^[A-Z][A-Za-z0-9]{1,39}$/;

let known: Set<string> | undefined;

function collect(schema: unknown, names: Set<string>): void {
  if (typeof schema !== "object" || schema === null) return;
  if ("properties" in schema && typeof schema.properties === "object") {
    for (const name of Object.keys(schema.properties ?? {})) names.add(name.toLowerCase());
  }
  for (const part of Object.values(schema)) collect(part, names);
}

/** Every field name in our schemas, in lower case. */
function knownNames(): Set<string> {
  if (known) return known;
  known = new Set();
  const all = Object.values(endpoints).flatMap(({ request, response }) => [request, response]);
  for (const schema of [...all, errorResponseSchema]) {
    collect(z.toJSONSchema(schema, { unrepresentable: "any", io: "input" }), known);
  }
  return known;
}

export const isUuid = (text: string): boolean => uuid.test(text);
export const isKnownField = (key: string): boolean => knownNames().has(key.toLowerCase());

/**
 * Which keys of an object may be shown. ggLeap also answers with maps, whose keys are data and can
 * be a person's name. So a key we do not know is shown only beside one we do know, and only when it
 * is written like a field.
 */
export function shownKeys(keys: readonly string[]): (key: string) => boolean {
  const hasKnown = keys.some(isKnownField);
  return (key) => isUuid(key) || isKnownField(key) || (hasKnown && looksLikeName.test(key));
}
