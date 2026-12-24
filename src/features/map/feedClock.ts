/**
 * The database's clock, as far as a browser can know it. A phone's own clock may be hours off, so
 * only the time that passes is taken from the phone.
 */
export function createDatabaseClock(readAt: string) {
  let anchor = { database: 0, wall: 0, steady: 0 };

  function set(database: number) {
    anchor = { database, wall: Date.now(), steady: performance.now() };
  }

  /* `performance.now` can stand still while a phone sleeps, and `Date.now` can be set back by hand.
     The larger of the two is right in both cases. */
  function now(): number {
    const passed = Math.max(Date.now() - anchor.wall, performance.now() - anchor.steady);
    return anchor.database + passed;
  }

  set(Date.parse(readAt));

  return {
    now,
    /** The database has been at this time, so we are not behind it. */
    atLeast(time: string) {
      if (Date.parse(time) > now()) set(Date.parse(time));
    },
    /** An answer read at `time` that can be at most `oldest` ms old: more than that, we run ahead. */
    agree(time: string, oldest: number) {
      const read = Date.parse(time);
      if (read > now() || now() > read + oldest) set(read);
    },
  };
}
