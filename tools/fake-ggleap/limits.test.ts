// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Limiter } from "./limiter";
import { errorOf, NOON, startFake } from "./test-client";

const read = "machines/get-all";

describe("the JWT", () => {
  it("is needed for every call but sign-in", async () => {
    const { send, fake } = await startFake();
    expect((await send(read, {}, { jwt: null })).status).toBe(401);
    expect((await send(read, {}, { jwt: "made-up" })).status).toBe(401);
    // Without "Bearer " in front, a real JWT is refused too.
    const jwt = await startFake().then(({ signIn }) => signIn());
    const bare = new Request(`http://fake.test/${read}`, { headers: { authorization: jwt } });
    expect((await fake.fetch(bare)).status).toBe(401);
  });

  it("refuses a JWT whose expiry was edited", async () => {
    const { send, signIn } = await startFake();
    const [header, , signature] = (await signIn()).split(".");
    const payload = Buffer.from(JSON.stringify({ exp: 9_999_999_999 })).toString("base64url");
    const forged = `${header}.${payload}.${signature}`;
    expect((await send(read, {}, { jwt: forged })).status).toBe(401);
  });

  it("works for 10 minutes and not a second longer", async () => {
    const { send, control, signIn } = await startFake();
    await control("clock", { advanceSeconds: 599 });
    expect((await send(read, {})).status).toBe(200);
    await control("clock", { advanceSeconds: 1 });
    expect((await send(read, {})).status).toBe(401);
    await signIn();
    expect((await send(read, {})).status).toBe(200);
  });

  it("is refused to a wrong AuthToken", async () => {
    const { send } = await startFake({ authToken: "a-token" });
    const answer = await send("authorization/public-api/auth", { AuthToken: "another" });
    expect(answer.status).toBe(401);
  });
});

describe("the limits", () => {
  it("allow 20 calls in any 60 seconds, sign-in included", async () => {
    const { send, control } = await startFake(); // 1 call: the sign-in
    await control("clock", { advanceSeconds: 30 });
    for (let i = 0; i < 19; i++) expect((await send(read, {})).status).toBe(200);
    const refused = await send(read, {});
    expect(refused.status).toBe(429);
    expect((await errorOf(refused)).ErrorCode).toBe("RateLimitExceeded");

    // At 60 s the sign-in has left the window, but the refused call has not. Neither does the
    // next one: whoever keeps trying stays shut out.
    await control("clock", { advanceSeconds: 30 });
    expect((await send(read, {})).status).toBe(429);
    await control("clock", { advanceSeconds: 30 });
    expect((await send(read, {})).status).toBe(200);
  });

  it("allow 5 sign-ins a minute", async () => {
    const { signIn, send } = await startFake();
    for (let i = 0; i < 4; i++) await signIn();
    const sixth = await send("authorization/public-api/auth", { AuthToken: "a-token" });
    expect(sixth.status).toBe(429);
    expect((await send(read, {})).status).toBe(200);
  });

  it("allow 10,000 calls a day, counted from midnight UTC", () => {
    const limiter = new Limiter();
    const midnight = Date.parse("2026-12-23T00:00:00Z");
    // One call every 4 seconds stays under the minute limit.
    for (let i = 0; i < 10_000; i++) limiter.take(midnight + i * 4_000, false);
    expect(() => limiter.take(midnight + 86_399_000, false)).toThrow("Daily quota exceeded");
    expect(() => limiter.take(midnight + 86_400_000, false)).not.toThrow();
  });

  it("refuse calls over the daily quota until midnight UTC", async () => {
    const { send, control } = await startFake({ now: "2026-12-23T23:55:00Z" });
    await control("limits", { perDay: 2 });
    expect((await send(read, {})).status).toBe(200);
    const refused = await send(read, {});
    expect(refused.status).toBe(429);
    expect((await errorOf(refused)).ErrorCode).toBe("QuotaExceeded");
    await control("clock", { now: "2026-12-24T00:00:00Z" });
    expect((await send(read, {})).status).toBe(200);
  });

  it("count calls refused for a bad JWT", async () => {
    const { send } = await startFake();
    for (let i = 0; i < 19; i++) {
      expect((await send(read, {}, { jwt: "made-up" })).status).toBe(401);
    }
    expect((await send(read, {})).status).toBe(429);
  });

  it("start fresh, with the starting clock, after reset()", async () => {
    const { fake, send, control, signIn } = await startFake();
    await control("clock", { advanceSeconds: 3600 });
    await signIn();
    for (let i = 0; i < 25; i++) await send(read, {});
    fake.reset();
    await signIn();
    expect((await send(read, {})).status).toBe(200);
    const clock = await control("clock", { advanceSeconds: 0 });
    expect(await clock.json()).toEqual({ now: NOON.replace("Z", ".000Z"), frozen: true });
  });
});
