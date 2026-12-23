import { ApiError } from "./errors";

const MINUTE = 60_000;

/** The Basic plan. The spec adds 5 a minute for sign-in. */
const basicPlan = { perMinute: 20, perDay: 10_000, authPerMinute: 5 };
export type Limits = typeof basicPlan;

/**
 * GUESS (S2): the minute is any 60 seconds in a row, refused calls count too (also those with a
 * bad JWT), and both refusals are a 429. These are the harder readings.
 */
export class Limiter {
  private limits: Limits = { ...basicPlan };
  private calls: number[] = [];
  private signIns: number[] = [];
  private day = "";
  private today = 0;

  change(limits: Partial<Limits>): Limits {
    this.limits = { ...this.limits, ...limits };
    return this.limits;
  }

  /** Counts one call, or throws when it is over a limit. */
  take(now: number, isSignIn: boolean): void {
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.today = 0;
    }
    const inWindow = (time: number) => time > now - MINUTE && time <= now;
    this.calls = this.calls.filter(inWindow);
    this.signIns = this.signIns.filter(inWindow);

    this.today += 1;
    this.calls.push(now);
    if (isSignIn) this.signIns.push(now);

    if (this.today > this.limits.perDay) {
      throw new ApiError(429, "QuotaExceeded", "Daily quota exceeded. It resets at midnight UTC.");
    }
    if (
      this.calls.length > this.limits.perMinute ||
      (isSignIn && this.signIns.length > this.limits.authPerMinute)
    ) {
      throw new ApiError(429, "RateLimitExceeded", "Too many requests in a minute");
    }
  }
}
