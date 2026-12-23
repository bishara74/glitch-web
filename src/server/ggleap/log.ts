import type { EndpointName } from "./schemas";

export type LogDetail =
  string | number | boolean | null | LogDetail[] | { [key: string]: LogDetail };

/** One call that went wrong. Everything in `detail` has been through `redact.ts`. */
export type LogEntry = {
  event: "ggleap_call_failed" | "ggleap_answer_unreadable" | "ggleap_state_unavailable";
  endpoint: EndpointName;
  detail: LogDetail;
};
export type Log = (entry: LogEntry) => void;

const LONGEST = 8000;

/** One line of JSON, which the host's log search can read. */
export const logToConsole: Log = (entry) => {
  console.error(JSON.stringify(entry).slice(0, LONGEST));
};

/** Logging must never change what a caller hears about a booking or a top-up. */
export function report(log: Log, makeEntry: () => LogEntry): void {
  try {
    log(makeEntry());
  } catch {
    // Nothing sensible is left to do.
  }
}
