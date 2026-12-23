import "server-only";

/** Supabase could not be asked: no answer in time, no connection, or a fault on its side. */
export class AuthUnavailableError extends Error {
  override name = "AuthUnavailableError";
}

/**
 * Gives `work` this long, then throws AuthUnavailableError. The limit is around the whole of it,
 * because the Supabase library keeps retrying a request that fails, for up to 30 seconds.
 * `work` must pass the signal on: it ends open requests, and tells a late answer to change nothing.
 */
export async function withDeadline<T>(
  milliseconds: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new AuthUnavailableError(`Supabase did not answer within ${milliseconds} ms`));
      controller.abort();
    }, milliseconds);
  });
  try {
    // `race` keeps listening to the loser, so a late failure is not an unhandled rejection.
    return await Promise.race([work(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** `fetch` that also stops when the deadline passes. */
export function fetchUntil(signal: AbortSignal | undefined): typeof fetch {
  if (!signal) return fetch;
  return (input, init) =>
    fetch(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal,
    });
}

/**
 * For the clients that keep a session: their `fetch`, and whether the session cookies must stay as
 * they are for now. That is so after the deadline, when the request was answered without them, and
 * after Supabase answered 429 to a renewal. The library takes "too many requests" for a refusal and
 * drops the session, although its refresh token is still good.
 */
export function guardSession(signal?: AbortSignal) {
  let rateLimited = false;
  const send = fetchUntil(signal);
  const guarded: typeof fetch = async (input, init) => {
    const response = await send(input, init);
    const address = input instanceof Request ? input.url : String(input);
    if (address.includes("/auth/v1/token")) rateLimited = response.status === 429;
    return response;
  };
  return { fetch: guarded, mustKeepCookies: () => rateLimited || signal?.aborted === true };
}
