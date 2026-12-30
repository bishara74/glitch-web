import "server-only";
import { isOpen } from "@/lib/time";
import type { createApi } from "@/server/ggleap/api";
import type { GgleapDeps } from "@/server/ggleap/deps";
import { refusedByUs, type GgleapResult } from "@/server/ggleap/errors";
import { consoleRow, machineRow, oneRowEach, type ConsoleRow, type MachineRow } from "./live-state";
import type { LiveContext, LiveStore } from "./live-store";
import type { Job } from "./tick";

export type LiveApi = Pick<ReturnType<typeof createApi>, "getMachines" | "getConsoles">;

const SECOND = 1000;
/** Minutes before opening and after closing that count as open (section 4.3 of the plan). */
const MARGIN = 30;
const WHILE_CLOSED = 5 * 60 * SECOND;
/** A tick may come a little early, so half a tick early is on time, as in `begin_tick`. */
const EARLY = 15 * SECOND;
/**
 * ggLeap's share of the job's time, which is at least 6 seconds. A call that hangs is given up then,
 * and the other one's answer can still be written.
 */
const CALLS_END = 5 * SECOND;

/**
 * The tick starts this job every 30 seconds. While the center is closed it lets most of them pass.
 * It looks at the last sync that worked, so after a failure the next tick tries again.
 */
function isDue(at: Date, { schedule, liveAt }: LiveContext): boolean {
  if (liveAt === null || isOpen(at, schedule, MARGIN)) return true;
  const age = at.getTime() - liveAt.getTime();
  // Below zero: a clock that jumped ahead and back.
  return age < 0 || age >= WHILE_CLOSED - EARLY;
}

/** Reads every PC and console from ggLeap, writes what changed and checks in who sat down. */
export function createLiveSync({
  api,
  store,
  startTimer,
}: {
  api: LiveApi;
  store: LiveStore;
  startTimer: GgleapDeps["startTimer"];
}): Job {
  return {
    name: "live",
    everySeconds: 30,
    async run({ at, signal, countCall }) {
      const context = await store.read(at, signal);
      if (!context.syncEnabled || !isDue(at, context)) return;

      const deadline = new AbortController();
      const stopTimer = startTimer(CALLS_END, () => deadline.abort());
      const either = AbortSignal.any([signal, deadline.signal]);
      const options = { priority: "background", signal: either } as const;
      const [machines, consoles] = await Promise.all([
        api.getMachines(options),
        api.getConsoles(options),
      ]).finally(stopTimer);
      signal.throwIfAborted();

      const answers: [string, GgleapResult<unknown>][] = [
        ["machines", machines],
        ["consoles", consoles],
      ];
      const problems: string[] = [];
      for (const [name, answer] of answers) {
        if (answer.ok || !refusedByUs(answer.error)) countCall();
        if (!answer.ok) problems.push(`${name}: ${answer.error.kind}, ${answer.error.message}`);
        if (answer.leftOut) problems.push(`${name}: ${answer.leftOut} left out, unreadable`);
      }
      /** One odd device never stops the rest from being saved, but the job says that it was there. */
      const each = <Row extends MachineRow | ConsoleRow>(name: string, rows: Row[]) => {
        const kept = oneRowEach(rows);
        const repeated = rows.length - kept.length;
        if (repeated > 0) problems.push(`${name}: ${repeated} listed more than once`);
        return kept;
      };

      if (machines.ok || consoles.ok) {
        const devices = {
          machines: machines.ok ? each("machines", machines.data.Machines.map(machineRow)) : null,
          // ggLeap goes on listing a console that was deleted. For us it is gone.
          consoles: consoles.ok
            ? each(
                "consoles",
                consoles.data.Devices.filter(({ Deleted }) => !Deleted).map(consoleRow),
              )
            : null,
        };
        await store.save(at, devices, signal);
        // After it, and not part of it: the map is right also when this fails. The `visits` job finds
        // the same arrivals again.
        try {
          problems.push(...(await store.checkIn(at, signal)));
        } catch (error) {
          problems.push(`check-in: ${String(error)}`);
        }
      }
      if (problems.length > 0) throw new Error(problems.join("; "));
    },
  };
}
