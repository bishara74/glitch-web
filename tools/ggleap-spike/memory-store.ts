import { z } from "zod";
import type { EndpointName } from "../../src/server/ggleap/schemas";
import type { CallAnswer, GgleapStore, TokenAnswer } from "../../src/server/ggleap/store";

const WINDOW = 62_000;
const LONGEST_PAUSE = 600_000;
const SIGN_IN: EndpointName = "authorization/public-api/auth";

/** What must outlive one run: ggLeap still counts the calls of the run before. Never the token. */
export const limiterState = z.object({
  calls: z.array(z.object({ at: z.number(), endpoint: z.string() })),
  day: z.string(),
  today: z.number(),
  pausedUntil: z.number(),
  reason: z.enum(["rate_limited", "quota_exhausted"]),
});
export type LimiterState = z.output<typeof limiterState>;

export const noCalls = (): LimiterState => ({
  calls: [],
  day: "",
  today: 0,
  pausedUntil: 0,
  reason: "rate_limited",
});

type Options = { now: () => number; state: LimiterState; save: (state: LimiterState) => void };

/**
 * The client's shared state for a script that runs alone: the same limits as 0002_gg_private.sql,
 * without a database. `unlimited` counts the calls but refuses none, for spike S2.
 */
export function memoryStore({ now, state, save }: Options) {
  let token: { jwt: string; at: number } | null = null;
  /** Set while somebody signs in, so that two calls side by side sign in once. */
  let signingInUntil = 0;

  function count(endpoint: EndpointName): void {
    state.calls.push({ at: now(), endpoint });
    state.today += 1;
    save(state);
  }

  function tidy(): void {
    const day = new Date(now()).toISOString().slice(0, 10);
    if (state.day !== day) Object.assign(state, { day, today: 0 });
    // A time in the future is left from before the clock was set back.
    state.calls = state.calls.filter(({ at }) => at > now() - WINDOW && at <= now());
    if (state.pausedUntil > now() + LONGEST_PAUSE) state.pausedUntil = 0;
  }

  function check(endpoint: EndpointName): CallAnswer {
    if (state.pausedUntil > now()) {
      return { verdict: state.reason, retry_at: new Date(state.pausedUntil) };
    }
    if (state.today >= 10_000) {
      const midnight = Date.parse(`${state.day}T00:00:00Z`) + 86_400_000;
      return { verdict: "quota_exhausted", retry_at: new Date(midnight) };
    }
    const signIns = state.calls.filter((call) => call.endpoint === SIGN_IN);
    const oldest = [
      // There may be more than 20 after S2. It opens when only 19 are left.
      state.calls.at(-20)?.at,
      endpoint === SIGN_IN && signIns.length >= 5 ? signIns.at(-5)?.at : undefined,
    ].filter((at) => at !== undefined);
    if (oldest.length === 0) return { verdict: "ok" };
    return { verdict: "rate_limited", retry_at: new Date(Math.max(...oldest) + WINDOW) };
  }

  const limited: GgleapStore = {
    async acquireToken(_lease, rejected): Promise<TokenAnswer> {
      if (token?.jwt === rejected) token = null;
      const isFresh = token && now() < token.at + 5 * 60_000;
      if (token && isFresh) return { verdict: "use", jwt: token.jwt };
      if (signingInUntil > now()) return { verdict: "wait" };
      signingInUntil = now() + 10_000;
      return { verdict: "renew", jwt: null };
    },
    async saveToken(_lease, jwt) {
      token = { jwt, at: now() };
      signingInUntil = 0;
    },
    async releaseToken() {
      signingInUntil = 0;
    },
    async takeCall(endpoint) {
      tidy();
      const answer = check(endpoint);
      if (answer.verdict === "ok") count(endpoint);
      return answer;
    },
    async pause(reason) {
      const until = now() + (reason === "quota_exhausted" ? LONGEST_PAUSE : WINDOW);
      Object.assign(state, { pausedUntil: Math.max(state.pausedUntil, until), reason });
      save(state);
      return new Date(state.pausedUntil);
    },
  };
  const unlimited: GgleapStore = {
    ...limited,
    async takeCall(endpoint) {
      tidy();
      count(endpoint);
      return { verdict: "ok" };
    },
  };
  return { limited, unlimited };
}
