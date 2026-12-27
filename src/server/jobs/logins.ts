import "server-only";
import { z } from "zod";
import { openPassword } from "@/server/booking/login-secret";
import { refusedByUs, type GgleapError, type GgleapResult } from "@/server/ggleap";
import type { createApi } from "@/server/ggleap/api";
import type { GgleapDeps } from "@/server/ggleap/deps";
import type { LoginResult, LoginsStore, LoginTask } from "./logins-store";
import type { Job } from "./tick";

export type LoginsApi = Pick<
  ReturnType<typeof createApi>,
  "checkUsername" | "createUser" | "getUserDetails"
>;
type Ask = <T>(
  call: (options: { priority: "background"; signal: AbortSignal }) => Promise<GgleapResult<T>>,
) => Promise<GgleapResult<T>>;

/** The job has at least 6 seconds, and needs some of it to write the result. */
const CALLS_END = 5500;

/** The first word, and the rest. ggLeap takes 30 characters of each. */
function namesOf(customer: string): { FirstName?: string; LastName?: string } {
  const [first = "", ...rest] = customer.split(/\s+/).filter(Boolean);
  const cut = (text: string) => text.slice(0, 30).toWellFormed().trim();
  const [FirstName, LastName] = [cut(first), cut(rest.join(" "))];
  return { ...(FirstName && { FirstName }), ...(LastName && { LastName }) };
}

/** Nothing certain. Only the kind and our own words are kept, never what ggLeap repeats. */
function retry({ kind, message, retryAt }: GgleapError, tried: boolean): LoginResult {
  const limited = kind === "rate_limited" || kind === "quota_exhausted";
  return {
    kind: "retry",
    tried,
    error: `${kind}, ${message}`,
    ...(limited && { not_sent: true, retry_at: retryAt?.toISOString() }),
  };
}

/** Makes the ggLeap accounts that were asked for with a booking, once staff said yes to it. */
export function createLogins({
  api,
  store,
  startTimer,
}: {
  api: LoginsApi;
  store: LoginsStore;
  startTimer: GgleapDeps["startTimer"];
}) {
  /** It is there, and it can only be the one we sent. */
  async function found(task: LoginTask, ask: Ask): Promise<LoginResult> {
    if (!task.wantsId) return { kind: "found" };
    const answer = await ask((options) => api.getUserDetails({ Username: task.username }, options));
    const uuid = z.guid().safeParse(answer.ok ? answer.data.User?.Uuid : null);
    // Without its id the customer can use it all the same.
    return { kind: "found", ...(uuid.success && { user_uuid: uuid.data }) };
  }

  /** Null: it is no longer ours to send. */
  async function make(task: LoginTask, ask: Ask, signal: AbortSignal): Promise<LoginResult | null> {
    const { username: Username, tried } = task;
    const known = await ask((options) => api.checkUsername({ Username }, options));
    if (!known.ok) return retry(known.error, tried);
    if (known.data.Exists) return tried ? found(task, ask) : { kind: "taken" };
    if (task.lookOnly) return { kind: "refused", error: "ggLeap did not get it in time" };

    const Password = openPassword(task.lockedPassword, task.idempotencyKey);
    if (Password === null) return { kind: "refused", error: "The password can't be read any more" };
    if (!(await store.goesOut(task, signal))) return null;
    const User = {
      Username,
      Password,
      ...namesOf(task.customerName),
      ...(task.customerPhone && { Phone: task.customerPhone }),
    };
    const answer = await ask((options) =>
      api.createUser({ User }, { ...options, correlationId: task.bookingId }),
    );
    if (answer.ok) {
      const uuid = z.guid().safeParse(answer.data.UserUuid);
      return { kind: "made", ...(uuid.success && { user_uuid: uuid.data }) };
    }
    const { kind, message, outcome } = answer.error;
    if (outcome === "unknown") return retry(answer.error, true);
    // After an earlier try this can be about our own, that landed since we looked.
    if ((kind === "validation" || kind === "conflict") && !tried) {
      return { kind: "refused", error: `${kind}, ${message}` };
    }
    return retry(answer.error, tried);
  }

  const job: Job = {
    name: "logins",
    // One account and two calls: with the live state and today's bookings that is all the background
    // has in a minute. `claim_login` says when they are free.
    everySeconds: 60,
    async run({ signal, countCall }) {
      const task = await store.claim(signal);
      if (!task) return;
      const deadline = new AbortController();
      const stopTimer = startTimer(CALLS_END, () => deadline.abort());
      const calls = AbortSignal.any([signal, deadline.signal]);
      const ask: Ask = async (call) => {
        const answer = await call({ priority: "background", signal: calls });
        if (answer.ok || !refusedByUs(answer.error)) countCall();
        return answer;
      };
      let result: LoginResult | null;
      try {
        result = await make(task, ask, signal);
      } finally {
        stopTimer();
      }
      // What breaks above, or is not recorded, is looked up again once the claim has run out.
      if (result) await store.settle(task, result, signal);
      if (result?.kind === "retry" && !result.not_sent) {
        throw new Error(result.error ?? "No answer");
      }
    },
  };
  return { job };
}
