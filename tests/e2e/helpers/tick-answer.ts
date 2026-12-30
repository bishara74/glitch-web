import { expect } from "@playwright/test";

export type JobAnswer = { name: string; ok: boolean; calls: number };
/** `gg_sync_state.last_error` of the two jobs, as it stood when the answer came. */
export type JobErrors = { live?: string | null; bookings?: string | null };

// The background has 10 calls a minute. A minute of the clock takes 6 for the live sync, 2 for the
// near bookings and now and then one to sign in, so an order that was sent makes a read wait for the
// next tick (DECISIONS.md, T-027). These are the only words a job stores when our own limiter, and
// nothing else, stopped it; beside each, how many of its calls still went out.
const full = "rate_limited, Not sent: our own limiter is full";
const heldBack: Record<keyof JobErrors, Record<string, number>> = {
  live: {
    [`Error: machines: ${full}`]: 1,
    [`Error: consoles: ${full}`]: 1,
    [`Error: machines: ${full}; consoles: ${full}`]: 0,
  },
  bookings: { [`Error: ${full}`]: 0 },
};

/** Every job went well. Only after the outbox sent something may our limiter have held a read back. */
export function expectTickAnswer(jobs: JobAnswer[], errors: JobErrors, outboxSent: boolean) {
  const ms = expect.any(Number) as unknown;
  const calls = expect.any(Number) as unknown;
  const went = (name: string) => ({ name, ok: true, ms, calls });
  const wentOrWaited = (name: keyof JobErrors) => {
    const failed = jobs.some((job) => job.name === name && !job.ok);
    const made = heldBack[name][errors[name] ?? ""];
    return outboxSent && failed && made !== undefined
      ? { name, ok: false, ms, calls: made }
      : went(name);
  };
  // The bookings are due at every second tick.
  expect(jobs.filter(({ name }) => name !== "bookings")).toEqual([
    { ...went("clock"), calls: 0 },
    // It asks ggLeap at every tick while the center is open, and less often at night.
    wentOrWaited("live"),
    { ...went("holds"), calls: 0 },
    // Tests running beside this one book, so there may be something to send to ggLeap.
    went("outbox"),
    went("logins"),
    { ...went("visits"), calls: 0 },
  ]);
  expect(jobs.filter(({ name }) => name === "bookings")).toEqual(
    jobs.length > 6 ? [wentOrWaited("bookings")] : [],
  );
}
