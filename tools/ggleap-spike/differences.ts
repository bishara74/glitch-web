import { redactText, safePath } from "../../src/server/ggleap/redact";
import { shownKeys } from "../../src/server/ggleap/field-names";
import { deviceTypes, endpoints, machineStates } from "../../src/server/ggleap/schemas";
import type { Recorded } from "./recorder";

/** Words that our schemas quietly turn into "Unknown" or "Other". */
function newWords(value: unknown, found: Set<string>): void {
  if (Array.isArray(value)) value.forEach((item) => newWords(item, found));
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  const { State, Type, DeviceType, ...rest } = value as Record<string, unknown>;
  const check = (field: string, word: unknown, known: readonly string[]) => {
    if (typeof word !== "string" || known.includes(word)) return;
    found.add(`${field}: a value we do not know: ${/^\w{1,30}$/.test(word) ? word : "<text>"}`);
  };
  if ("MachineUuid" in rest || "IsLocked" in rest) check("State", State, machineStates);
  check("DeviceType", DeviceType, deviceTypes);
  if ("Guests" in rest) check("Type", Type, deviceTypes);
  Object.values(rest).forEach((item) => newWords(item, found));
}

/** Where an answer of ggLeap does not fit our schemas. Only fields and types, never a value. */
export function differences(
  recorded: Pick<Recorded, "endpoint" | "status" | "response">,
): string[] {
  const { endpoint, status, response } = recorded;
  if (typeof status !== "number" || status < 200 || status > 299) return [];
  const body = status === 204 || response === null ? undefined : response;
  const parsed = endpoints[endpoint].response.safeParse(body);
  const words = new Set<string>();
  newWords(response, words);
  const issues = parsed.success
    ? []
    : parsed.error.issues.map(({ path, message }) => {
        const isField = shownKeys([]);
        const last = path.filter((part) => typeof part === "string" && isField(part)).at(-1);
        return `${last === undefined ? "the answer" : safePath(path)}: ${redactText(message)}`;
      });
  // One line for a whole list, not one for each of its items.
  const lines = [...issues, ...words].map((line) => line.replace(/\.\d+(?=[.:])/g, ".#"));
  return [...new Set(lines)].map((line) => `${endpoint}: ${line}`);
}
