import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStationFeed, readEveryMs } from "./feedStore";
import { aRange, aSnapshot, at, epoch } from "./feedTesting";
import { snapshotMaxAgeSeconds, type MapSnapshot } from "./snapshot";
import { useStationFeed } from "./useStationFeed";

type Listener = (payload: unknown) => void;
type Status = (status: string) => void;

class FakeChannel {
  listeners = new Map<string, Listener>();
  report: Status = () => {};
  removed = 0;
  constructor(readonly options: unknown) {}
  on(_type: string, filter: { table: string }, listener: Listener) {
    this.listeners.set(filter.table, listener);
    return this;
  }
  subscribe(report: Status) {
    this.report = report;
    return this;
  }
}

const channels: FakeChannel[] = [];
const createClient = vi.fn((...args: [string, string, unknown]) => {
  void args;
  let mine: FakeChannel | undefined;
  return {
    channel: (_name: string, options: unknown) => {
      mine = new FakeChannel(options);
      channels.push(mine);
      return mine;
    },
    removeAllChannels: async () => {
      if (mine) mine.removed += 1;
      mine?.report("CLOSED");
    },
  };
});
vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: [string, string, unknown]) => createClient(...args),
}));

/** What the server answers with now. */
let answer: () => Promise<Response>;
const request = vi.fn((url: string, init?: RequestInit) => {
  void url;
  return new Promise<Response>((resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    void answer().then(resolve, reject);
  });
});
/** Seconds since `epoch` by the database. The phone's clock below is an hour and more ahead. */
let dbStart = 0;
const dbSeconds = () => dbStart + Math.floor((performance.now() - monoStart) / 1000);
let monoStart = 0;
const serverHas = (over: Partial<MapSnapshot> = {}) => {
  answer = async () =>
    Response.json(aSnapshot({ readAt: at(dbSeconds()), liveAt: at(dbSeconds()), ...over }));
};

let online = true;
let hidden = false;
function setOnline(value: boolean) {
  online = value;
  window.dispatchEvent(new Event(value ? "online" : "offline"));
}
function setHidden(value: boolean) {
  hidden = value;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date", "performance", "setTimeout", "setInterval", "clearTimeout", "clearInterval"],
  });
  vi.setSystemTime(epoch + 5_000_000);
  monoStart = performance.now();
  dbStart = 0;
  channels.length = 0;
  online = true;
  hidden = false;
  createClient.mockClear();
  request.mockClear();
  serverHas();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Lets time pass, with the lazy chunks and the answers that are on their way. */
async function pass(seconds = 0) {
  await act(async () => {
    await vi.dynamicImportSettled();
    for (let left = seconds; left > 0; left -= 1) await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(0);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function open(initial = aSnapshot(), options: { reactStrictMode?: boolean } = {}) {
  const hook = renderHook((given: MapSnapshot) => useStationFeed(given), {
    initialProps: initial,
    ...options,
  });
  await pass();
  return hook;
}
/** Opens and lets the two reads that every start makes go by. */
async function openSettled(initial?: MapSnapshot) {
  const hook = await open(initial);
  await pass(6);
  request.mockClear();
  return hook;
}
const channel = () => {
  const last = channels.at(-1);
  if (!last) throw new Error("No channel was opened.");
  return last;
};
async function say(status: string) {
  act(() => channel().report(status));
  await pass();
}
/** Connects and lets both reads that follow a connection go by. */
async function connect() {
  await say("SUBSCRIBED");
  await pass(6);
  request.mockClear();
}
function send(
  table: "station_live" | "station_busy",
  eventType: string,
  row: object,
  when: number,
) {
  const [fresh, old] = eventType === "DELETE" ? [{}, row] : [row, {}];
  act(() =>
    channel().listeners.get(table)?.({
      table,
      eventType,
      commit_timestamp: at(when),
      new: fresh,
      old,
    }),
  );
}
const sendPlaying = (when: number) =>
  send("station_live", "UPDATE", { station_id: "pc-07", state: "playing", busy_until: null }, when);

describe("the first view", () => {
  it("is the given snapshot, at the database's time, before anything is loaded", () => {
    const initial = aSnapshot();
    const { result } = renderHook(() => useStationFeed(initial));
    expect(result.current.snapshot).toBe(initial);
    expect(result.current.now.toISOString()).toBe(at(0));
    expect(result.current).toMatchObject({ isStale: false, staleMinutes: 0, isOffline: false });
  });

  it("reads no clock while it renders, which a prerender would refuse", () => {
    const clock = vi.spyOn(Date, "now");
    createStationFeed(aSnapshot()).getState();
    expect(clock).not.toHaveBeenCalled();
  });

  it("opens one channel for both tables, with the publishable key and no session", async () => {
    await open();
    expect(channels).toHaveLength(1);
    expect([...channel().listeners.keys()]).toEqual(["station_live", "station_busy"]);
    expect(channel().options).toEqual({ config: { postgres_changes_options: { wait: true } } });
    expect(createClient).toHaveBeenCalledWith(
      "http://127.0.0.1:54321",
      "sb_publishable_test",
      expect.objectContaining({
        auth: expect.objectContaining({ persistSession: false, detectSessionInUrl: false }),
      }),
    );
  });
});

describe("Realtime", () => {
  it("shows a change at once", async () => {
    const { result } = await open();
    await connect();
    sendPlaying(10);
    expect(result.current.snapshot.live["pc-07"]?.state).toBe("playing");
    const range = aRange("a", "ps-1", 7200, 9000);
    const row = { id: range.id, station_id: "ps-1", starts_at: range.from, ends_at: range.to };
    send("station_busy", "INSERT", row, 11);
    expect(result.current.snapshot.busy).toEqual([range]);
    send("station_busy", "DELETE", { id: range.id }, 12);
    expect(result.current.snapshot.busy).toEqual([]);
  });

  it("reads again when it connects, and once more when no answer can be from before", async () => {
    await open();
    request.mockClear(); // The read at the start.
    await say("SUBSCRIBED");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "/api/map/state",
      expect.objectContaining({ cache: "no-store" }),
    );
    await pass(6);
    expect(request).toHaveBeenCalledTimes(2);
    await pass(53);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("still reads once a minute, for what Realtime does not carry", async () => {
    const { result } = await open();
    await connect();
    serverHas({ closedStations: ["pc-01"] });
    await pass(60);
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current.snapshot.closedStations).toEqual(["pc-01"]);
    await pass(600);
    expect(request).toHaveBeenCalledTimes(11);
    expect(result.current.isStale).toBe(false);
  });

  it("does not let unreadable changes put the read off for ever", async () => {
    await open();
    await connect();
    for (let turn = 0; turn < 4; turn += 1) {
      send("station_live", "UPDATE", { station_id: "pc-99" }, 10);
      await pass(3);
    }
    expect(request).toHaveBeenCalled();
  });

  it("tries to load the channel again when that fails", async () => {
    createClient.mockImplementationOnce(() => {
      throw new Error("no chunk");
    });
    await open();
    expect(channels).toHaveLength(0);
    await pass(31);
    expect(channels).toHaveLength(1);
  });

  it("tries a failed read again as soon as without the socket", async () => {
    await open();
    await connect();
    answer = async () => new Response(null, { status: 503 });
    await pass(60);
    expect(request).toHaveBeenCalledTimes(1);
    await pass(24);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("reads again for a change that it cannot understand", async () => {
    await open();
    await connect();
    send("station_live", "UPDATE", { station_id: "pc-99" }, 10);
    await pass(6);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("a change and a read that cross", () => {
  it.each([
    ["before the read is asked", "before"],
    ["while the answer is on its way", "during"],
    ["after an answer that was read before it", "after"],
  ])("keeps a change that comes %s", async (_name, moment) => {
    const { result } = await open();
    await connect();
    const old = Response.json(aSnapshot({ readAt: at(20), liveAt: at(20) }));
    let deliver = () => {};
    answer = () => new Promise((resolve) => (deliver = () => resolve(old)));
    if (moment === "before") sendPlaying(25);
    await pass(61);
    if (moment === "during") sendPlaying(25);
    await act(async () => deliver());
    await pass();
    if (moment === "after") sendPlaying(25);
    expect(result.current.snapshot.readAt).toBe(at(20));
    expect(result.current.snapshot.live["pc-07"]?.state).toBe("playing");
  });

  it("is not set back by an older answer", async () => {
    const { result } = await open();
    await connect();
    await pass(61);
    const { readAt } = result.current.snapshot;
    serverHas({ readAt: at(1), closedStations: ["pc-01"] });
    await pass(61);
    expect(result.current.snapshot.readAt).toBe(readAt);
  });
});

describe("without the socket", () => {
  it("asks often enough for a change to show within 30 seconds, however old the answer", () => {
    // One second to spare for the answer to arrive.
    expect(readEveryMs.down).toBe((30 - snapshotMaxAgeSeconds - 1) * 1000);
  });

  it.each(["CHANNEL_ERROR", "TIMED_OUT", "nothing at all"])(
    "reads every 24 seconds after %s",
    async (status) => {
      const { result } = await openSettled();
      if (status !== "nothing at all") await say(status);
      serverHas({ live: { "pc-07": { state: "playing", busyUntil: null } } });
      await pass(23);
      expect(request).not.toHaveBeenCalled();
      await pass(1);
      expect(request).toHaveBeenCalledTimes(1);
      expect(result.current.snapshot.live["pc-07"]?.state).toBe("playing");
      await pass(72);
      expect(request).toHaveBeenCalledTimes(4);
    },
  );

  it("reads every 24 seconds after a socket that worked goes down, and reads on its return", async () => {
    await open();
    await connect();
    await say("CHANNEL_ERROR");
    await pass(48);
    expect(request).toHaveBeenCalledTimes(2);
    request.mockClear();
    await say("SUBSCRIBED");
    await pass(6);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("opens a new channel after one that was closed for good", async () => {
    await open();
    await connect();
    await say("CLOSED");
    await pass(31);
    expect(channels).toHaveLength(2);
    expect(channels[0]?.removed).toBe(1);
  });

  it("keeps the last good map when a read fails, and says that it is stale", async () => {
    serverHas({ closedStations: ["pc-01"] });
    const { result } = await openSettled();
    for (const failure of [
      async () => new Response(null, { status: 503 }),
      async () => Response.json({ nonsense: true }),
      async () => Promise.reject(new TypeError("no network")),
    ]) {
      answer = failure;
      await pass(25);
    }
    expect(request).toHaveBeenCalledTimes(3);
    expect(result.current.snapshot.closedStations).toEqual(["pc-01"]);
    await pass(50);
    expect(result.current).toMatchObject({ isStale: true, staleMinutes: 2 });
    await pass(60);
    expect(result.current.staleMinutes).toBe(3);
    serverHas();
    await pass(24);
    expect(result.current).toMatchObject({ isStale: false, staleMinutes: 0 });
  });

  it("gives up on an answer that does not come, and asks again", async () => {
    await openSettled();
    answer = () => new Promise(() => {});
    await pass(24);
    expect(request).toHaveBeenCalledTimes(1);
    await pass(24);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });
});

describe("the clock", () => {
  it("is the database's, and moves on by itself", async () => {
    const { result } = await open();
    await pass(10);
    expect(result.current.now.getTime() - epoch).toBeGreaterThanOrEqual(5_000);
    expect(result.current.now.getTime() - epoch).toBeLessThanOrEqual(10_000);
  });

  it("does not follow the phone's clock when that is set back", async () => {
    const { result } = await open();
    vi.setSystemTime(epoch - 86_400_000);
    await pass(10);
    expect(result.current.now.getTime() - epoch).toBeGreaterThanOrEqual(5_000);
    expect(result.current.now.getTime() - epoch).toBeLessThanOrEqual(10_000);
  });

  it("counts the time a phone slept", async () => {
    const { result } = await open();
    online = false;
    vi.setSystemTime(Date.now() + 600_000);
    await pass(5);
    expect(result.current).toMatchObject({ isStale: true, staleMinutes: 10 });
  });

  it("is corrected by the next answer when the phone's clock jumps ahead", async () => {
    const { result } = await open();
    vi.setSystemTime(Date.now() + 600_000);
    await pass(36);
    expect(Math.abs(result.current.now.getTime() - epoch - 36_000)).toBeLessThanOrEqual(6_000);
  });

  it("catches up with a change from later than it thought", async () => {
    const { result } = await open();
    await connect();
    sendPlaying(100);
    expect(result.current.now.toISOString()).toBe(at(100));
  });
});

describe("offline and hidden", () => {
  it("says that it is offline, asks nothing, and reads on return", async () => {
    const { result } = await open();
    await connect();
    act(() => setOnline(false));
    expect(result.current.isOffline).toBe(true);
    await pass(180);
    expect(request).not.toHaveBeenCalled();
    expect(result.current.isStale).toBe(true);
    act(() => setOnline(true));
    await pass();
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ isOffline: false, isStale: false });
  });

  it("asks nothing while hidden, and reads on return", async () => {
    await open();
    await connect();
    act(() => setHidden(true));
    await pass(180);
    expect(request).not.toHaveBeenCalled();
    act(() => setHidden(false));
    await pass();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("reads again after a read that was already on its way at the return", async () => {
    await open();
    await connect();
    let deliver = () => {};
    const good = aSnapshot({ readAt: at(70) });
    answer = () => new Promise((resolve) => (deliver = () => resolve(Response.json(good))));
    await pass(60);
    act(() => setHidden(false));
    serverHas();
    await act(async () => deliver());
    await pass();
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe("its life", () => {
  it("reads at once when the page brought an old snapshot along", async () => {
    dbStart = 600;
    serverHas({ live: { "pc-07": { state: "playing", busyUntil: null } } });
    const { result } = await open();
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current.snapshot.live["pc-07"]?.state).toBe("playing");
    expect(result.current.now.toISOString()).toBe(at(600));
  });

  it("takes the database's time from a newer snapshot of the server's page", async () => {
    const hook = await openSettled();
    hook.rerender(aSnapshot({ readAt: at(500) }));
    expect(hook.result.current.now.toISOString()).toBe(at(500));
  });

  it("takes a newer snapshot from the server's page", async () => {
    const hook = await open();
    hook.rerender(aSnapshot({ readAt: at(50), closedStations: ["pc-02"] }));
    expect(hook.result.current.snapshot.closedStations).toEqual(["pc-02"]);
  });

  it("leaves nothing behind", async () => {
    const hook = await open();
    await say("SUBSCRIBED");
    hook.unmount();
    expect(channel().removed).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    request.mockClear();
    setOnline(true);
    setHidden(false);
    await pass(120);
    expect(request).not.toHaveBeenCalled();
    expect(channels).toHaveLength(1);
  });

  it("runs once in StrictMode: one channel, one timer, one read at a time", async () => {
    await open(aSnapshot(), { reactStrictMode: true });
    expect(channels.filter((made) => made.removed === 0)).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    expect(request).toHaveBeenCalledTimes(1);
    await pass(6);
    expect(request).toHaveBeenCalledTimes(2);
    await pass(24);
    expect(request).toHaveBeenCalledTimes(3);
  });
});
