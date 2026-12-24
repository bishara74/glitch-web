import { describe, expect, it } from "vitest";
import type { MapChange } from "./changes";
import { applyChange, startFeed, staleness, withChange, withSnapshot } from "./feed";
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
  const liveAt = at(0);
  const after = (seconds: number) => staleness(liveAt, Date.parse(at(seconds)));

  it("is stale from 2 minutes on", () => {
    expect(after(119)).toEqual({ isStale: false, staleMinutes: 0 });
    expect(after(120)).toEqual({ isStale: true, staleMinutes: 2 });
    expect(after(239)).toEqual({ isStale: true, staleMinutes: 3 });
  });

  it("is stale without any sync, with no minutes to name", () => {
    expect(staleness(null, Date.parse(at(0)))).toEqual({ isStale: true, staleMinutes: 0 });
  });
});
