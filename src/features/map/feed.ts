/**
 * The live feed of the map as pure functions. Every time here is the database's: `readAt` of a
 * snapshot and `at` of a change. All are written alike, so they can be compared as text.
 *
 * Changes and fetched snapshots cross: an answer of /api/map/state can be some seconds old, older
 * than a change that has already arrived. So the newest change of each entry is kept and put over
 * every snapshot that was read before it.
 */
import type { MapChange } from "./changes";
import type { MapSnapshot } from "./snapshot";

type Busy = MapSnapshot["busy"][number];
type BusyChange = Extract<MapChange, { table: "station_busy" }>;
type LiveChange = Extract<MapChange, { table: "station_live" }>;

function applyLive(snapshot: MapSnapshot, { stationId, live }: LiveChange): MapSnapshot {
  const held = snapshot.live[stationId];
  if (!live && !held) return snapshot;
  if (live && held && held.state === live.state && held.busyUntil === live.busyUntil) {
    return snapshot;
  }
  const next = { ...snapshot.live };
  if (live) next[stationId] = live;
  else delete next[stationId];
  return { ...snapshot, live: next };
}

const sameRange = (a: Busy, b: Busy) =>
  a.stationId === b.stationId && a.from === b.from && a.to === b.to;

/** The order of `map_snapshot()`: the earliest first. */
const earlier = (a: Busy, b: Busy) =>
  a.from.localeCompare(b.from) || a.stationId.localeCompare(b.stationId);

function applyBusy(snapshot: MapSnapshot, { id, busy }: BusyChange): MapSnapshot {
  const held = snapshot.busy.find((range) => range.id === id);
  if (!busy && !held) return snapshot;
  if (busy && held && sameRange(busy, held)) return snapshot;
  const others = snapshot.busy.filter((range) => range.id !== id);
  return { ...snapshot, busy: busy ? [...others, busy].sort(earlier) : others };
}

/**
 * The snapshot with one change in it. The same object when nothing differs, which includes a change
 * from before the snapshot was read: that is in it already.
 */
export function applyChange(snapshot: MapSnapshot, change: MapChange): MapSnapshot {
  if (change.at < snapshot.readAt) return snapshot;
  return change.table === "station_live"
    ? applyLive(snapshot, change)
    : applyBusy(snapshot, change);
}

/** The newest change of every entry that the base snapshot may not hold. */
export type Changes = ReadonlyMap<string, MapChange>;

export type Feed = {
  /** The newest snapshot that was read. */
  base: MapSnapshot;
  changes: Changes;
  /** `base` with `changes` in it: what the map shows. */
  view: MapSnapshot;
};

export function startFeed(base: MapSnapshot): Feed {
  return { base, changes: new Map(), view: base };
}

const entryOf = (change: MapChange) =>
  change.table === "station_live" ? `live ${change.stationId}` : `busy ${change.id}`;

/** A change that arrives late does not undo a newer one. Of two of one moment, the later arrival. */
export function withChange(feed: Feed, change: MapChange): Feed {
  const key = entryOf(change);
  const known = feed.changes.get(key);
  if (change.at < feed.base.readAt || (known && change.at < known.at)) return feed;
  const changes = new Map(feed.changes).set(key, change);
  return { ...feed, changes, view: applyChange(feed.view, change) };
}

/** A snapshot that is not newer than the one we have changes nothing. */
export function withSnapshot(feed: Feed, base: MapSnapshot): Feed {
  if (base.readAt <= feed.base.readAt) return feed;
  const changes = new Map([...feed.changes].filter(([, change]) => change.at >= base.readAt));
  return { base, changes, view: [...changes.values()].reduce(applyChange, base) };
}

const staleAfter = 2 * 60_000;

/** Stale when ggLeap told us nothing for 2 minutes. `staleMinutes` is 0 when there is none to name. */
export function staleness(liveAt: string | null, now: number) {
  if (liveAt === null) return { isStale: true, staleMinutes: 0 };
  const age = now - Date.parse(liveAt);
  const isStale = age >= staleAfter;
  return { isStale, staleMinutes: isStale ? Math.floor(age / 60_000) : 0 };
}
