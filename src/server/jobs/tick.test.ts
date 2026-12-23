// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTick, type Job, type TickStore } from "./tick";

const NOON = new Date("2026-12-23T10:00:00Z");
type Finish = Parameters<TickStore["finish"]>;

/** Every job is due. What the runner reports is kept. */
function memoryStore(change: Partial<TickStore> = {}) {
  const finished: { results: Finish[1]; release: Finish[2] }[] = [];
  const store: TickStore = {
    begin: async (_tick, jobs) => ({ at: NOON, due: jobs.map(({ name }) => name) }),
    finish: async (_tick, results, release) => {
      finished.push({ results, release });
      return true;
    },
    ...change,
  };
  return { store, finished };
}

const job = (name: string, run: Job["run"] = async () => {}, more: Partial<Job> = {}): Job => ({
  name,
  everySeconds: 30,
  run,
  ...more,
});
const forever = () => new Promise<void>(() => {});
/** Stops when told to, as `fetch` does. */
const obedient: Job["run"] = ({ signal }) =>
  new Promise((_resolve, reject) =>
    signal.addEventListener("abort", () => reject(new Error("aborted"))),
  );

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  logged.mockRestore();
});

/** Runs a tick to its end and says how long it took. */
async function tick(jobs: Job[], store: TickStore, secrets?: string[]) {
  const start = Date.now();
  const running = runTick({ jobs, store, now: Date.now, secrets }).then((summary) => ({
    summary,
    took: Date.now() - start,
  }));
  await vi.advanceTimersByTimeAsync(60_000);
  return running;
}

describe("running what is due", () => {
  it("runs only the due jobs, and gives each the database's time", async () => {
    const [due, waiting] = [vi.fn(async () => {}), vi.fn(async () => {})];
    const { store, finished } = memoryStore({ begin: async () => ({ at: NOON, due: ["due"] }) });
    const { summary } = await tick([job("due", due), job("waiting", waiting)], store);
    expect(due).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ at: NOON }));
    expect(waiting).not.toHaveBeenCalled();
    expect(summary).toEqual({ status: "done", jobs: [{ name: "due", ok: true, ms: 0, calls: 0 }] });
    expect(finished).toEqual([
      { results: [{ name: "due", ok: true, calls: 0, error: null }], release: true },
    ]);
  });

  it("runs nothing while another tick is running", async () => {
    const run = vi.fn(async () => {});
    const { store, finished } = memoryStore({ begin: async () => null });
    expect((await tick([job("a", run)], store)).summary).toEqual({ status: "busy" });
    expect(run).not.toHaveBeenCalled();
    expect(finished).toEqual([]);
  });

  it("counts the calls each job makes, also when it then fails", async () => {
    const { store, finished } = memoryStore();
    const jobs = [
      job("live", async ({ countCall }) => {
        countCall();
        countCall();
      }),
      job("coins", async ({ countCall }) => {
        countCall();
        throw new Error("no");
      }),
    ];
    await tick(jobs, store);
    expect(finished[0]?.results.map(({ name, calls }) => [name, calls])).toEqual([
      ["live", 2],
      ["coins", 1],
    ]);
  });
});

describe("a job that goes wrong", () => {
  it.each([
    ["rejects", async () => Promise.reject(new Error("broken"))],
    [
      "throws at once",
      () => {
        throw new Error("broken");
      },
    ],
  ])("that %s does not stop the others", async (_how, run) => {
    const { store, finished } = memoryStore();
    const other = vi.fn(async () => {});
    const { summary } = await tick([job("bad", run), job("good", other)], store);
    expect(other).toHaveBeenCalledOnce();
    expect(summary).toMatchObject({ status: "done", jobs: [{ ok: false }, { ok: true }] });
    expect(finished[0]?.results[0]).toMatchObject({ ok: false, error: "Error: broken" });
    expect(logged).toHaveBeenCalledOnce();
  });

  it("hides secrets and personal data in what it stores and logs, and never answers with it", async () => {
    const { store, finished } = memoryStore();
    const text =
      "Bearer abc.def for lina@example.test, +1 202 555 0100, key hunter2 " + "x".repeat(900);
    const bad = job("bad", async () => Promise.reject(new Error(text)));
    const { summary } = await tick([bad], store, ["hunter2"]);
    const error = finished[0]?.results[0]?.error ?? "";
    expect(error.length).toBeLessThanOrEqual(500);
    for (const place of [error, JSON.stringify(logged.mock.calls)]) {
      expect(place).not.toMatch(/abc|lina|202|hunter2/);
      expect(place).toContain("...100");
    }
    expect(JSON.stringify(summary)).not.toMatch(/Error|key/);
  });

  it("gives a slow job its own limit, tells it to stop, and keeps the others' results", async () => {
    const { store, finished } = memoryStore();
    const jobs = [job("slow", obedient, { limitSeconds: 2 }), job("quick")];
    const { summary, took } = await tick(jobs, store);
    expect(took).toBe(2000);
    expect(summary).toMatchObject({ jobs: [{ name: "slow", ok: false }, { ok: true }] });
    expect(finished[0]?.results[0]?.error).toBe("Not finished within 2 seconds");
    expect(finished[0]?.release).toBe(true);
  });

  it("keeps the lease while a job ignores the signal, so the next tick can't double it", async () => {
    const { store, finished } = memoryStore();
    await tick([job("stubborn", forever)], store);
    expect(finished[0]).toMatchObject({ release: false, results: [{ ok: false }] });
  });
});

describe("the 10 seconds", () => {
  it("hold when the database is as slow as allowed and every job hangs", async () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const { store } = memoryStore({
      begin: async () => {
        await wait(1900);
        return { at: NOON, due: ["a", "b"] };
      },
      finish: async () => {
        await forever();
        return true;
      },
    });
    const jobs = [job("a", forever), job("b", obedient, { limitSeconds: 60 })];
    const { summary, took } = await tick(jobs, store);
    expect(took).toBeLessThan(10_000);
    expect(summary.status).toBe("not_recorded");
  });

  it("runs nothing when the database does not answer", async () => {
    const run = vi.fn(async () => {});
    const { store } = memoryStore({ begin: async () => forever().then(() => null) });
    const { summary, took } = await tick([job("a", run)], store);
    expect(summary).toEqual({ status: "unavailable" });
    expect(took).toBe(2000);
    expect(run).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledOnce();
  });
});

it("says so when the results could not be written, or the lease was lost", async () => {
  const failing = memoryStore({ finish: async () => Promise.reject(new Error("down")) });
  expect((await tick([job("a")], failing.store)).summary.status).toBe("not_recorded");
  const lost = memoryStore({ finish: async () => false });
  expect((await tick([job("a")], lost.store)).summary.status).toBe("not_recorded");
  expect(logged).toHaveBeenCalledTimes(2);
});
