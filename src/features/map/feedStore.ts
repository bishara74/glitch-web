/**
 * Keeps one map true. One timer beats every second and does all that is due: the next read, giving
 * up on a slow one, reopening the channel and moving the clock. Reads stop while the page is hidden
 * or the browser is offline, and one follows each return.
 */
import { startFeed, staleness, withChange, withSnapshot, type Feed } from "./feed";
import type { ChannelListener } from "./feedChannel";
import { createDatabaseClock } from "./feedClock";
import type { MapSnapshot } from "./snapshot";

export type FeedState = {
  snapshot: MapSnapshot;
  now: Date;
  isStale: boolean;
  staleMinutes: number;
};

const beatMs = 1000;
/**
 * With the socket, for what it does not carry; without it or after a failure, to catch up. A change
 * has to show within 30 seconds, and an answer can be 5 seconds old (`snapshotMaxAgeSeconds`, which
 * a test holds this against: importing it here would load Zod with the page).
 */
export const readEveryMs = { up: 60_000, down: 24_000 };
/** An answer can be a few seconds old. One more read after this surely starts after "now". */
const settleMs = 6000;
const giveUpMs = 15_000;
const reopenMs = 30_000;
/** How often `now` moves when nothing else happens. */
const showClockEveryMs = 5000;

export function createStationFeed(initial: MapSnapshot) {
  let feed: Feed = startFeed(initial);
  const clock = createDatabaseClock(initial.readAt);
  const listeners = new Set<() => void>();
  const at = (now: number): FeedState => ({
    snapshot: feed.view,
    now: new Date(now),
    ...staleness(feed.view.liveAt, now, feed.view.schedule),
  });
  let state = at(Date.parse(initial.readAt));

  function publish() {
    const next = at(clock.now());
    const moved = Math.abs(next.now.getTime() - state.now.getTime()) >= showClockEveryMs;
    const same =
      next.snapshot === state.snapshot &&
      next.isStale === state.isStale &&
      next.staleMinutes === state.staleMinutes;
    if (same && !moved) return;
    state = next;
    listeners.forEach((listener) => listener());
  }

  function set(next: Feed) {
    feed = next;
    publish();
  }

  /** Connects to the server. Returns how to disconnect, after which nothing is left behind. */
  function start(): () => void {
    clock.now(); // From here on it runs.
    let stopped = false;
    let up = false;
    let failed = false;
    let askedAt = performance.now();
    let settleAt = Infinity;
    let reopenAt = Infinity;
    let reading: AbortController | undefined;
    let again = false;
    let closeChannel = () => {};

    const canRead = () => navigator.onLine && !document.hidden;

    async function read() {
      if (!canRead()) return;
      if (reading) {
        again = true;
        return;
      }
      const request = new AbortController();
      reading = request;
      askedAt = performance.now();
      try {
        const { readState, oldestAnswerMs } = await import("./feedRead");
        if (request.signal.aborted) return;
        const snapshot = await readState(request.signal);
        if (stopped || request.signal.aborted) return;
        clock.agree(snapshot.readAt, oldestAnswerMs + performance.now() - askedAt);
        failed = false;
        set(withSnapshot(feed, snapshot));
      } catch {
        failed = true;
        // The last good map stays. `liveAt` grows old and the page says so.
      } finally {
        if (reading === request) reading = undefined;
        if (again && !stopped) {
          again = false;
          void read();
        }
      }
    }

    /** After a gap, changes may be lost: read now, and once more when no answer can predate it. */
    function catchUp() {
      settleAt = performance.now() + settleMs;
      void read();
    }

    const listener: ChannelListener = {
      change(change) {
        if (stopped) return;
        if (!change) {
          settleAt = Math.min(settleAt, performance.now() + settleMs);
          return;
        }
        clock.atLeast(change.at);
        set(withChange(feed, change));
      },
      status(status) {
        if (stopped) return;
        up = status === "up";
        if (up) catchUp();
        if (status === "closed") {
          const close = closeChannel;
          closeChannel = () => {}; // Closing reports "closed" once more.
          close();
          reopenAt = performance.now() + reopenMs;
        }
      },
    };

    async function open() {
      reopenAt = Infinity;
      try {
        const { openMapChannel } = await import("./feedChannel");
        if (!stopped) closeChannel = openMapChannel(listener);
      } catch {
        // No chunk or no settings: the reads go on, and this is tried again.
        reopenAt = performance.now() + reopenMs;
      }
    }

    function beat() {
      const time = performance.now();
      if (reading && time - askedAt >= giveUpMs) {
        reading.abort();
        reading = undefined;
      }
      if (time >= reopenAt) void open();
      if (time >= settleAt) {
        settleAt = Infinity;
        void read();
      } else if (time - askedAt >= readEveryMs[up && !failed ? "up" : "down"]) void read();
      publish();
    }

    function onReturn() {
      if (canRead()) catchUp();
      publish();
    }

    const timer = setInterval(beat, beatMs);
    window.addEventListener("online", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    // The page may be an old one, brought back: nothing here can tell how old its map is.
    catchUp();
    void open();

    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("online", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      reading?.abort();
      closeChannel();
    };
  }

  return {
    start,
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** A snapshot that the server's page brought along. */
    offer(snapshot: MapSnapshot) {
      clock.atLeast(snapshot.readAt);
      set(withSnapshot(feed, snapshot));
    },
  };
}
