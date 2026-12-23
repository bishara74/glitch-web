import { ok } from "@/lib/result";
import { sleepUntil, type GgleapDeps } from "./deps";
import { refusedByUs, refuse, stoppedEarly, type GgleapResult } from "./errors";
import { SIGN_IN, type Send } from "./send";
import type { Priority } from "./store";

/** Shorter than the lease in 0002_gg_private.sql, so a slow sign-in ends before it is given away. */
const SIGN_IN_TIMEOUT: Record<Priority, number> = { interactive: 8000, background: 6000 };
const ASK_AGAIN = 250;
const LONGEST_WAIT = 9000;

export type GetToken = (
  priority: Priority,
  rejected?: string,
  signal?: AbortSignal,
) => Promise<GgleapResult<string>>;

/**
 * The token every copy of the server shares. Whoever finds it older than 5 minutes takes a short
 * lease and renews it; the others go on with the old one, or wait when there is none.
 * Pass the token that got a 401 as `rejected`.
 */
export function createGetToken(deps: GgleapDeps, send: Send): GetToken {
  const { store, authToken } = deps;

  async function renew(
    lease: string,
    priority: Priority,
    oldToken: string | null,
    signal?: AbortSignal,
  ): Promise<GgleapResult<string>> {
    let signIn;
    try {
      signIn = await send(
        SIGN_IN,
        { AuthToken: authToken },
        { priority, timeoutMs: SIGN_IN_TIMEOUT[priority], signal },
      );
    } catch (cause) {
      // Nothing was sent, so the next caller may try at once.
      await store.releaseToken(lease, null).catch(() => undefined);
      throw cause;
    }
    if (signIn.ok) {
      // The token works even when we cannot share it. The lease then runs out by itself.
      await store.saveToken(lease, signIn.data.Jwt).catch(() => undefined);
      return ok(signIn.data.Jwt);
    }
    // When our own limiter refused it or the job was stopped, a person may still get through.
    const isOurs = refusedByUs(signIn.error) || signal?.aborted;
    await store.releaseToken(lease, isOurs ? null : signIn.error.kind);
    return oldToken ? ok(oldToken) : signIn;
  }

  return async function getToken(priority, rejected, signal) {
    const lease = crypto.randomUUID();
    const giveUpAt = deps.now() + LONGEST_WAIT;
    for (;;) {
      const answer = await store.acquireToken(lease, rejected);
      if (answer.verdict === "use") return ok(answer.jwt);
      if (answer.verdict === "renew") {
        return renew(lease, priority, answer.jwt, signal);
      }
      if (answer.verdict === "failed") {
        return refuse(answer.failure, "Not sent: the ggLeap sign-in has just failed", {
          retryAt: answer.retry_at,
        });
      }
      if (deps.now() >= giveUpAt) {
        return refuse("timeout", "Not sent: waited too long for a ggLeap token");
      }
      await sleepUntil(deps, ASK_AGAIN, signal);
      if (signal?.aborted) return stoppedEarly();
    }
  };
}
