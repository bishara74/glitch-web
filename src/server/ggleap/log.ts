import type { EndpointName } from "./schemas";

/** One call that went wrong. Everything in `detail` has been through `redact`. */
export type LogEntry = {
  event: "ggleap_call_failed" | "ggleap_answer_unreadable" | "ggleap_state_unavailable";
  endpoint: EndpointName;
  detail: unknown;
};
export type Log = (entry: LogEntry) => void;

const LONGEST = 4000;

/** One line of JSON, which the host's log search can read. */
export const logToConsole: Log = (entry) => {
  console.error(JSON.stringify(entry).slice(0, LONGEST));
};
