/** Made-up sessions for unit tests: a cookie as the browser would send it, and Supabase's answers. */
export const person = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated" };
export const sessionCookieName = "sb-localhost-auth-token";

const base64url = (value: object | string) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

export function sessionEnding(inSeconds: number, refreshToken = "old-token", id = person.id) {
  const exp = Math.floor(Date.now() / 1000) + inSeconds;
  const token = [{ alg: "HS256", typ: "JWT" }, { sub: id, exp }, {}].map(base64url).join(".");
  return {
    access_token: token,
    refresh_token: refreshToken,
    expires_at: exp,
    expires_in: inSeconds,
    token_type: "bearer",
    user: { ...person, id },
  };
}

export const cookieValue = (session: object | string) => `base64-${base64url(session)}`;

/** An answer that never comes, until the caller gives up. */
export const neverAnswers: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });
