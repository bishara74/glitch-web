// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotMaxAgeSeconds } from "@/features/map/snapshot";
import { testEnv } from "../../../tests/e2e/test-env";

const { connected } = vi.hoisted(() => ({ connected: vi.fn() }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: connected,
}));

const fromDatabase = {
  readAt: "2026-11-19T18:00:00.123456+00:00",
  liveAt: null,
  live: {},
  busy: [],
  closedStations: ["pc-02"],
  rules: {
    minMinutes: 60,
    maxMinutes: 360,
    stepMinutes: 60,
    raceMinMinutes: 30,
    raceMaxMinutes: 180,
    raceStepMinutes: 30,
    horizonDays: 7,
    leadMinutes: 10,
    walkinBufferMinutes: 60,
    maxStations: 10,
    bookingEnabled: true,
  },
  schedule: { hours: [], closures: [], utcOffsetMinutes: null },
};

const fetchMock = vi.fn<typeof fetch>();
const logged = vi.spyOn(console, "error");
let GET: () => Promise<Response>;

const later = (milliseconds: number, make: () => Response) => async () => {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
  return make();
};
const database = {
  works: later(50, () => Response.json(fromDatabase)),
  /** Never answers, and stops when it is told to. */
  hangs: ((_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) satisfies typeof fetch,
  refuses: async () => Response.json({ message: "no", code: "42501" }, { status: 403 }),
  talksNonsense: async () => Response.json({ ...fromDatabase, live: { "pc-99": {} } }),
};

beforeEach(async () => {
  for (const [name, value] of Object.entries(testEnv)) vi.stubEnv(name, value);
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers();
  fetchMock.mockReset();
  logged.mockReset().mockImplementation(() => {});
  connected.mockReset().mockResolvedValue(undefined);
  // What is shared lives in the module, so each test gets a new one.
  vi.resetModules();
  ({ GET } = await import("@/app/api/map/state/route"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Asks this many times at once and waits for the clock to get there. */
async function ask(times: number, wait = 100) {
  const answers = Promise.all(Array.from({ length: times }, () => GET()));
  await vi.advanceTimersByTimeAsync(wait);
  return answers;
}

describe("GET /api/map/state", () => {
  it("answers the snapshot, with the prices", async () => {
    fetchMock.mockImplementation(database.works);
    const [answer] = await ask(1);
    expect(answer?.status).toBe(200);
    expect(await answer?.json()).toEqual({
      ...fromDatabase,
      readAt: "2026-11-19T18:00:00.123Z",
      prices: {
        "pc-regular": { ils: 8, unit: "person-hour" },
        "pc-vip-1": { ils: 12, unit: "person-hour" },
        "pc-vip-2": { ils: 12, unit: "person-hour" },
        "ps5-regular": { ils: 10, unit: "person-hour" },
        "ps5-vip-1": { ils: 15, unit: "person-hour" },
        "ps5-vip-2": { ils: 15, unit: "person-hour" },
        racing: { ils: 10, unit: "seat-half-hour" },
      },
    });
  });

  it("asks the database once for 500 browsers, and again after 3 seconds", async () => {
    fetchMock.mockImplementation(database.works);
    const answers = await ask(500);
    expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([200]));
    await ask(500, 2800);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    await ask(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("lets the host's network answer, but never so long that the promised age is passed", async () => {
    fetchMock.mockImplementation(database.works);
    const [answer] = await ask(1);
    expect(answer?.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=2");
    expect(snapshotMaxAgeSeconds).toBe(3 + 2);
  });

  it("answers 503 to all after 3 seconds without the database, from one try", async () => {
    fetchMock.mockImplementation(database.hangs);
    const answers = await ask(500, 3000);
    expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([503]));
    expect(answers[0]?.headers.get("cache-control")).toBe("no-store");
    expect(await answers[0]?.text()).toBe("");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it.each(["refuses", "talksNonsense"] as const)("answers 503 when it %s", async (fault) => {
    fetchMock.mockImplementation(database[fault]);
    const [answer] = await ask(1);
    expect(answer?.status).toBe(503);
    expect(JSON.stringify(logged.mock.calls)).not.toContain(testEnv.SUPABASE_SECRET_KEY);

    // Nobody waits for a failure to pass.
    fetchMock.mockImplementation(database.works);
    expect((await ask(1))[0]?.status).toBe(200);
  });

  it("asks nothing while a page is being prerendered", async () => {
    connected.mockReturnValue(new Promise(() => {}));
    void GET();
    await vi.advanceTimersByTimeAsync(100);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
