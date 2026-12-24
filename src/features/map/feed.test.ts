import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Schedule } from "@/lib/time";
import type { MapChange } from "./changes";
import { applyChange, liveJob, startFeed, staleness, withChange, withSnapshot } from "./feed";
import { aChange, aRange, aSnapshot, at } from "./feedTesting";

const playing = { state: "playing" as const, busyUntil: null };
const free = { state: "free" as const, busyUntil: null };

describe("applyChange", () => {
  it("writes and removes a live state without touching the given snapshot", () => {
    const before = aSnapshot();
    const after = applyChange(before, aChange.live(1, "pc-07", playing));
    expect(after.live["pc-07"]).toEqual(playing);
    expect(before.live["pc-07"]).toBeUndefined();
    expect(applyChange(after, aChange.live(2, "pc-07", null)).live).toEqual({});
  });

  it("adds, moves and removes a booked range, the earliest first", () => {
    const late = aRange("a", "ps-1", 7200, 9000);
    const early = aRange("b", "pc-01", 3600, 5400);
    let snapshot = applyChange(aSnapshot({ busy: [late] }), aChange.busy(1, "b", early));
    expect(snapshot.busy).toEqual([early, late]);
    const moved = aRange("b", "pc-01", 9000, 9900);
    snapshot = applyChange(snapshot, aChange.busy(2, "b", moved));
    expect(snapshot.busy).toEqual([late, moved]);
    expect(applyChange(snapshot, aChange.busy(3, "a", null)).busy).toEqual([moved]);
  });

  it("ignores a change from before the snapshot was read: it is already in it", () => {
    const snapshot = aSnapshot();
    expect(applyChange(snapshot, aChange.live(-1, "pc-07", playing))).toBe(snapshot);
  });

  it("returns the same snapshot when nothing differs, so a repeat costs no render", () => {
    const change = aChange.live(1, "pc-07", playing);
    const once = applyChange(aSnapshot(), change);
    expect(applyChange(once, change)).toBe(once);
    const range = aRange("a", "ps-1", 7200, 9000);
    const held = aSnapshot({ busy: [range] });
    expect(applyChange(held, aChange.busy(1, "a", { ...range }))).toBe(held);
    expect(applyChange(held, aChange.busy(1, "zz", null))).toBe(held);
  });
});

describe("the order of changes and snapshots", () => {
  const apply = (changes: MapChange[]) => changes.reduce(withChange, startFeed(aSnapshot()));

  it("lets a late change not undo a newer one", () => {
    const feed = apply([aChange.live(5, "pc-07", free), aChange.live(2, "pc-07", playing)]);
    expect(feed.view.live["pc-07"]).toEqual(free);
  });

  it("lets a late insertion not bring back a removed range", () => {
    const range = aRange("a", "ps-1", 7200, 9000);
    const feed = apply([aChange.busy(5, "a", null), aChange.busy(2, "a", range)]);
    expect(feed.view.busy).toEqual([]);
  });

  it("keeps the later arrival of two changes of one moment", () => {
    const feed = apply([aChange.live(5, "pc-07", playing), aChange.live(5, "pc-07", free)]);
    expect(feed.view.live["pc-07"]).toEqual(free);
  });

  it("replays newer changes over a snapshot that was read before them", () => {
    const range = aRange("a", "ps-1", 7200, 9000);
    let feed = apply([aChange.busy(10, "a", range), aChange.live(10, "pc-07", playing)]);
    feed = withSnapshot(feed, aSnapshot({ readAt: at(8) }));
    expect(feed.view.readAt).toBe(at(8));
    expect(feed.view.busy).toEqual([range]);
    expect(feed.view.live["pc-07"]).toEqual(playing);
  });

  it("forgets changes that a snapshot already holds", () => {
    let feed = apply([aChange.live(5, "pc-07", playing)]);
    feed = withSnapshot(feed, aSnapshot({ readAt: at(30), live: { "pc-07": free } }));
    expect(feed.view.live["pc-07"]).toEqual(free);
    expect(feed.changes.size).toBe(0);
    expect(withChange(feed, aChange.live(20, "pc-07", playing))).toBe(feed);
  });

  it("refuses a snapshot that is older than the one it has", () => {
    const feed = startFeed(aSnapshot({ readAt: at(30) }));
    expect(withSnapshot(feed, aSnapshot({ readAt: at(27) }))).toBe(feed);
    expect(withSnapshot(feed, aSnapshot({ readAt: at(30) }))).toBe(feed);
  });
});

describe("staleness", () => {
  /* Open 12:00 to 02:00, two hours ahead of UTC: the live job counts 09:30 to 00:30 UTC as open. */
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    opens: "12:00",
    closes: "02:00",
    closed: false,
  }));
  const schedule = { hours, closures: [], utcOffsetMinutes: 120 };

  /** What the map says at `now` (UTC) about a sync that is `seconds` old. */
  function aged(now: string, seconds: number, given: Schedule = schedule) {
    const time = Date.parse(now);
    return staleness(new Date(time - seconds * 1000).toISOString(), time, given);
  }
  const fresh = { isStale: false, staleMinutes: 0 };
  const stale = (minutes: number) => ({ isStale: true, staleMinutes: minutes });

  it("is stale from 2 minutes on while the center is open", () => {
    expect(aged("2026-11-19T18:00:00Z", 119)).toEqual(fresh);
    expect(aged("2026-11-19T18:00:00Z", 120)).toEqual(stale(2));
    expect(aged("2026-11-19T18:00:00Z", 239)).toEqual(stale(3));
  });

  it("is stale from 7 minutes on while it is closed, when the job may wait 5", () => {
    expect(aged("2026-11-19T05:00:00Z", 315)).toEqual(fresh);
    expect(aged("2026-11-19T05:00:00Z", 419)).toEqual(fresh);
    expect(aged("2026-11-19T05:00:00Z", 420)).toEqual(stale(7));
  });

  it("gives the job 2 minutes to catch up when the margin before opening begins", () => {
    expect(aged("2026-11-19T09:29:59Z", 300)).toEqual(fresh);
    expect(aged("2026-11-19T09:30:00Z", 300)).toEqual(fresh);
    expect(aged("2026-11-19T09:31:59Z", 300)).toEqual(fresh);
    expect(aged("2026-11-19T09:32:00Z", 120)).toEqual(stale(2));
    expect(aged("2026-11-19T09:31:00Z", 420)).toEqual(stale(7));
  });

  it("allows 7 minutes as soon as the margin after closing ends", () => {
    expect(aged("2026-11-20T00:29:59Z", 180)).toEqual(stale(3));
    expect(aged("2026-11-20T00:30:00Z", 180)).toEqual(fresh);
  });

  it("is still open after midnight", () => {
    // 00:05 on Friday in Bethlehem, in Thursday's opening hours.
    expect(aged("2026-11-19T22:05:00Z", 180)).toEqual(stale(3));
  });

  it("is closed all of a closed day, but not in the last hours of the day before", () => {
    const closed = { ...schedule, closures: ["2026-11-19" as const] };
    expect(aged("2026-11-19T18:00:00Z", 180, closed)).toEqual(fresh);
    expect(aged("2026-11-19T18:00:00Z", 420, closed)).toEqual(stale(7));
    // 00:30 on the closed day: Wednesday evening is still on.
    expect(aged("2026-11-18T22:30:00Z", 180, closed)).toEqual(stale(3));
  });

  it("is stale without any sync, with no minutes to name", () => {
    expect(staleness(null, Date.parse(at(0)), schedule)).toEqual({
      isStale: true,
      staleMinutes: 0,
    });
  });

  it("counts the same margin and wait as the live job", () => {
    const job = readFileSync("src/server/jobs/syncLive.ts", "utf8");
    expect(job).toContain(`const MARGIN = ${liveJob.marginMinutes};`);
    expect(job).toContain(`const WHILE_CLOSED = ${liveJob.whileClosedMinutes} * 60 * SECOND;`);
    expect(job).toContain("isOpen(at, schedule, MARGIN)");
  });
});
