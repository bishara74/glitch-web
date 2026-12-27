import "server-only";
import { refusedByUs, type GgleapResult, type Priority } from "@/server/ggleap";
import type { GgleapDeps } from "@/server/ggleap/deps";
import { send, type Ask, type CallOptions, type OutboxApi } from "./outbox-send";
import type { OutboxOutcome, OutboxStore, OutboxTask, TaskResult } from "./outbox-store";
import type { Job } from "./tick";

const SECOND = 1000;
/** The job has at least 6 seconds, and needs some of it to write the results. */
const JOB_CALLS_END = 5.5 * SECOND;
/** An order takes up to 3 calls, so a later one is left for the next tick. */
const LAST_START = 2.5 * SECOND;
/** While a customer waits. Far below the 45 seconds that a claim lasts. */
const NOW_CALLS_END = 10 * SECOND;
/** Orders in one tick. Each takes 1 to 3 calls, and the background has 10 a minute. */
const A_TICK = 3;

export type SendOutcome =
  /** `requested`: ggLeap refused it and has one like it, so staff are asked. Or nobody said yes yet. */
  | { status: "confirmed" | "pending_sync" | "requested" }
  /** `stations`: those that ggLeap did not give. Empty when it is about something else. */
  | { status: "failed"; stations: string[] };

function forCustomer({ status, stations }: OutboxOutcome): SendOutcome {
  if (status === "pending_sync" || status === "requested") return { status };
  if (status === "confirmed" || status === "checked_in" || status === "completed") {
    return { status: "confirmed" };
  }
  return { status: "failed", stations };
}

/** Writes our bookings and cancellations to ggLeap, in the tick and while a person waits. */
export function createOutbox({
  api,
  store,
  startTimer,
}: {
  api: OutboxApi;
  store: OutboxStore;
  startTimer: GgleapDeps["startTimer"];
}) {
  /** Writes the result. One that can't be written counts as a try without an answer, so it ends. */
  const record = (task: OutboxTask, result: TaskResult, signal: AbortSignal) =>
    store.settle(task, result, signal).catch((error: unknown) => {
      console.error(
        JSON.stringify({ event: "outbox_not_recorded", order: task.id, error: String(error) }),
      );
      return store.settle(task, { kind: "retry", error: "The result was not recorded" }, signal);
    });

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

      let late = false;
      const stopLate = startTimer(LAST_START, () => void (late = true));
      const problems: string[] = [];
      let held: TaskResult | null = null;
      try {
        // One after the other: side by side they would each use a call to look, and none could create.
        for (const task of tasks) {
          const result: TaskResult =
            held ??
            (late
              ? { kind: "retry", not_sent: true, error: "No time left in this tick" }
              : await send(task, api, ask));
          const waits = result.kind === "retry" && result.not_sent === true;
          // No call is left, so the others need not try.
          if (waits) held = result;
          else if (result.kind === "retry" || result.kind === "invalid") {
            problems.push(`${task.op}: ${result.error ?? result.kind}`);
          }
          await record(task, result, signal).catch(() => problems.push("not recorded"));
        }
      } finally {
        stopTimer();
        stopLate();
      }
      if (problems.length > 0) throw new Error(problems.join("; "));
    },
  };

  /** Tries a booking that was just approved at once. Never throws: what does not work out now is left to the job. */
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
      return forCustomer(await record(task, result, database()));
    } catch (error) {
      console.error(JSON.stringify({ event: "send_now_failed", bookingId, error: String(error) }));
      return { status: "pending_sync" };
    } finally {
      stopTimer();
    }
  }

  return { job, sendNow };
}
