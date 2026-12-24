import "server-only";
import { refusedByUs, type GgleapResult, type Priority } from "@/server/ggleap";
import type { GgleapDeps } from "@/server/ggleap/deps";
import { send, type Ask, type CallOptions, type OutboxApi } from "./outbox-send";
import type { OutboxOutcome, OutboxStore } from "./outbox-store";
import type { Job } from "./tick";

const SECOND = 1000;
/** The job has at least 6 seconds, and needs some of it to write the results. */
const JOB_CALLS_END = 5.5 * SECOND;
/** While a customer waits. Far below the 45 seconds that a claim lasts. */
const NOW_CALLS_END = 10 * SECOND;
/** Orders in one tick. Each takes 1 to 3 calls, and the background has 10 a minute. */
const A_TICK = 3;

export type SendOutcome =
  | { status: "confirmed" | "pending_sync" }
  /** `stations`: those that ggLeap did not give. Empty when it is about something else. */
  | { status: "failed"; stations: string[] };

function forCustomer({ status, stations }: OutboxOutcome): SendOutcome {
  if (status === "pending_sync") return { status };
  if (status === "failed" || status === "cancelled" || status === "no_show") {
    return { status: "failed", stations };
  }
  return { status: "confirmed" };
}

/** Writes our bookings and cancellations to ggLeap, in the tick and while a customer waits. */
export function createOutbox({
  api,
  store,
  startTimer,
}: {
  api: OutboxApi;
  store: OutboxStore;
  startTimer: GgleapDeps["startTimer"];
}) {
  const job: Job = {
    name: "outbox",
    everySeconds: 30,
    async run({ signal, countCall }) {
      const tasks = await store.claim(A_TICK, null, signal);
      if (tasks.length === 0) return;

      const deadline = new AbortController();
      const stopTimer = startTimer(JOB_CALLS_END, () => deadline.abort());
      const either = AbortSignal.any([signal, deadline.signal]);
      const once = async <T>(
        call: (options: CallOptions) => Promise<GgleapResult<T>>,
        priority: Priority,
      ) => {
        const answer = await call({ priority, signal: either });
        if (answer.ok || !refusedByUs(answer.error)) countCall();
        return answer;
      };
      const ask: Ask = async (call) => {
        const answer = await once(call, "background");
        // When the day's calls run low the background gets none, but a customer waits for this one.
        const dayIsLow =
          !answer.ok && refusedByUs(answer.error) && answer.error.kind === "quota_exhausted";
        return dayIsLow ? once(call, "interactive") : answer;
      };

      const problems: string[] = [];
      const settled = await Promise.allSettled(
        tasks.map(async (task) => {
          const result = await send(task, api, ask);
          if (result.kind === "retry" || result.kind === "invalid") {
            problems.push(`${task.op}: ${result.error ?? result.kind}`);
          }
          await store.settle(task, result, signal);
        }),
      ).finally(stopTimer);
      for (const each of settled) if (each.status === "rejected") problems.push("not recorded");
      if (problems.length > 0) throw new Error(problems.join("; "));
    },
  };

  /** Tries a new booking at once. Never throws: what does not work out now is left to the job. */
  async function sendNow(bookingId: string): Promise<SendOutcome> {
    const deadline = new AbortController();
    const stopTimer = startTimer(NOW_CALLS_END, () => deadline.abort());
    const database = () => AbortSignal.timeout(5 * SECOND);
    try {
      const [task] = await store.claim(1, bookingId, database());
      // The job has it, it is not due, or it is over already.
      if (!task) return forCustomer(await store.outcome(bookingId, database()));
      const options = { priority: "interactive", signal: deadline.signal } as const;
      const result = await send(task, api, (call) => call(options));
      return forCustomer(await store.settle(task, result, database()));
    } catch (error) {
      console.error(JSON.stringify({ event: "send_now_failed", bookingId, error: String(error) }));
      return { status: "pending_sync" };
    } finally {
      stopTimer();
    }
  }

  return { job, sendNow };
}
