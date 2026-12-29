/** One moment, on the wall clock and on the monotonic clock. */
export type Moment = { wall: number; monotonic: number };

export function moment(): Moment {
  return { wall: Date.now(), monotonic: performance.now() };
}

/**
 * Milliseconds between two moments, by the clock that moved more. The monotonic clock covers a
 * wall clock that was set back; the wall clock covers a monotonic clock that paused in sleep.
 */
export function elapsed(since: Moment, until = moment()) {
  return Math.max(until.wall - since.wall, until.monotonic - since.monotonic);
}
