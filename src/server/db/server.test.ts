// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testEnv } from "../../../tests/e2e/test-env";
import { AuthUnavailableError, withDeadline } from "./deadline";
import { currentUser, userClient } from "./server";
import {
  cookieValue,
  neverAnswers,
  person,
  sessionCookieName,
  sessionEnding,
} from "./testing/fake-session";

const { jar, connected } = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  connected: vi.fn(),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: connected,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void (value ? jar.set(name, value) : jar.delete(name)),
  }),
}));

const profile = { id: person.id, role: "customer", locale: "en", full_name: "Lina" };
const staff = { ...profile, role: "staff" };
const googleUser = {
  ...person,
  email: "staff@example.test",
  email_confirmed_at: "2026-12-26T00:00:00Z",
  identities: [{ provider: "google", identity_data: { email: "staff@example.test" } }],
};
const fetchMock = vi.fn<typeof fetch>();

/** Supabase's answers: one for the session, one for the profile. */
function answer(session: () => Response, row: () => Response = () => Response.json([profile])) {
  fetchMock.mockImplementation(async (input) =>
    String(input).includes("/auth/v1/") ? session() : row(),
  );
}

beforeEach(() => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  connected.mockReset().mockResolvedValue(undefined);
  jar.clear();
  jar.set(sessionCookieName, cookieValue(sessionEnding(3600)));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("currentUser", () => {
  it("returns the person Supabase confirms", async () => {
    answer(() => Response.json(person));
    expect(await currentUser()).toEqual(profile);
  });

  it.each(["otp", "password", "oauth"])(
    "requires Google OAuth for an existing staff role (%s)",
    async (method) => {
      const session = sessionEnding(3600);
      const [header, payload, signature] = session.access_token.split(".");
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as object;
      const signed = Buffer.from(JSON.stringify({ ...claims, amr: [{ method }] })).toString(
        "base64url",
      );
      jar.set(
        sessionCookieName,
        cookieValue({ ...session, access_token: [header, signed, signature].join(".") }),
      );
      answer(
        () => Response.json(googleUser),
        () => Response.json([staff]),
      );
      expect(await currentUser()).toEqual(method === "oauth" ? staff : null);
    },
  );

  it.each([
    [
      "network failure",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
    ["a 503 response", () => Response.json({}, { status: 503 })],
    ["a 429 response", () => Response.json({}, { status: 429 })],
  ])("keeps the staff session when the Google claims check sees %s", async (_case, failure) => {
    fetchMock
      .mockResolvedValueOnce(Response.json(googleUser))
      .mockResolvedValueOnce(Response.json([staff]))
      .mockImplementationOnce(async () => failure());
    const before = jar.get(sessionCookieName);
    await expect(currentUser()).rejects.toBeInstanceOf(AuthUnavailableError);
    expect(jar.get(sessionCookieName)).toBe(before);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("returns nobody when the Google claims check rejects the session", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(googleUser))
      .mockResolvedValueOnce(Response.json([staff]))
      .mockResolvedValueOnce(Response.json({}, { status: 403 }));
    expect(await currentUser()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("is nobody without a cookie, and asks nothing", async () => {
    jar.clear();
    expect(await currentUser()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not trust the cookie: Supabase refuses it, so nobody is signed in", async () => {
    answer(() => Response.json({ code: "bad_jwt", message: "bad" }, { status: 403 }));
    expect(await currentUser()).toBeNull();
  });

  it("takes the id from Supabase's answer, not from the cookie", async () => {
    const confirmed = "00000000-0000-4000-8000-000000000002";
    answer(() => Response.json({ ...person, id: confirmed }));
    await currentUser();
    const asked = fetchMock.mock.calls.map(([input]) => String(input));
    expect(asked.find((url) => url.includes("/profiles"))).toContain(`id=eq.${confirmed}`);
  });

  it.each<[string, () => Response, (() => Response)?]>([
    ["Auth answers 503", () => Response.json({}, { status: 503 })],
    ["Auth answers 500 with a page", () => new Response("<html>", { status: 500 })],
    ["Auth says to ask later", () => Response.json({ message: "slow down" }, { status: 429 })],
    [
      "the network fails",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
    [
      "the profile can't be read",
      () => Response.json(person),
      () => Response.json({ code: "XX000", message: "fault" }, { status: 500 }),
    ],
  ])("throws, and does not say nobody, when %s", async (_case, session, row) => {
    answer(session, row);
    await expect(currentUser()).rejects.toBeInstanceOf(AuthUnavailableError);
    expect(jar.has(sessionCookieName)).toBe(true);
  });

  it.each([3600, -10])(
    "throws after 3 seconds without an answer (session: %i s)",
    async (seconds) => {
      vi.useFakeTimers();
      jar.set(sessionCookieName, cookieValue(sessionEnding(seconds)));
      fetchMock.mockImplementation(neverAnswers);
      const settled = vi.fn();
      const asked = currentUser().catch(settled);
      await vi.advanceTimersByTimeAsync(2900);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      await asked;
      expect(settled).toHaveBeenCalledWith(expect.any(AuthUnavailableError));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(jar.has(sessionCookieName)).toBe(true);
    },
  );

  it("throws and keeps the cookie when a renewal is answered with 429", async () => {
    jar.set(sessionCookieName, cookieValue(sessionEnding(-10)));
    const before = jar.get(sessionCookieName);
    answer(() => Response.json({ code: "over_request_rate_limit" }, { status: 429 }));
    await expect(currentUser()).rejects.toBeInstanceOf(AuthUnavailableError);
    expect(jar.get(sessionCookieName)).toBe(before);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("is nobody, and drops the cookie, when Supabase refuses the renewal", async () => {
    jar.set(sessionCookieName, cookieValue(sessionEnding(-10)));
    answer(() => Response.json({ code: "refresh_token_not_found" }, { status: 400 }));
    expect(await currentUser()).toBeNull();
    expect(jar.has(sessionCookieName)).toBe(false);
  });

  it("does nothing before there is a request", async () => {
    connected.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    const settled = vi.fn();
    currentUser().then(settled, settled);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(settled).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("a code exchange", () => {
  /** Trades a code as the callback does, with Supabase answering after this long. */
  async function exchangeAnsweredAfter(milliseconds: number) {
    vi.useFakeTimers();
    jar.clear();
    jar.set(`${sessionCookieName}-code-verifier`, cookieValue("v".repeat(56)));
    // Deaf to the signal, as an answer already on its way would be.
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve(Response.json(sessionEnding(3600))), milliseconds),
        ),
    );
    const exchange = withDeadline(5000, async (signal) =>
      (await userClient(signal)).auth.exchangeCodeForSession("code"),
    ).then(
      () => "signed in",
      (error: Error) => error.name,
    );
    await vi.advanceTimersByTimeAsync(60_000);
    return exchange;
  }

  it("sets the session when it is answered in time", async () => {
    expect(await exchangeAnsweredAfter(4000)).toBe("signed in");
    expect(jar.has(sessionCookieName)).toBe(true);
  });

  it("sets nothing when the answer comes after the limit", async () => {
    expect(await exchangeAnsweredAfter(6000)).toBe("AuthUnavailableError");
    expect(jar.has(sessionCookieName)).toBe(false);
  });
});

it("every module here is for the server only", () => {
  const folder = join(process.cwd(), "src/server/db");
  const modules = readdirSync(folder).filter((name) => /^[^.]+\.ts$/.test(name));
  expect(modules).toContain("admin.ts");
  for (const name of modules) {
    expect(readFileSync(join(folder, name), "utf8"), name).toMatch(/^import "server-only";/);
  }
});
