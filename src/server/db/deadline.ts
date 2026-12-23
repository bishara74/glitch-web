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
