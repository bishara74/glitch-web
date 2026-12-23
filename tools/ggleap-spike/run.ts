import { join, relative } from "node:path";
import { cleanUp, type Left } from "./cleanup";
import { Kit, type Options, type Spike } from "./kit";
import { saveOutcome } from "./save";
import { lock, setUp, type World } from "./setup";
import { SpikeStop } from "./target";
import { Tracked } from "./tracked";

const stopText = (error: unknown): string => {
  if (error instanceof SpikeStop) return error.message;
  // Its text could hold anything, so only its kind is shown.
  const where =
    error instanceof Error ? /ggleap-spike[\\/][\w\\/.-]+:\d+/.exec(error.stack ?? "") : null;
  return `The script itself failed (${error instanceof Error ? error.name : "error"} at ${where?.[0] ?? "?"}).`;
};

function reportLeft(print: World["print"], left: Left[]): void {
  if (left.length === 0) return;
  print("\nNOT CLEANED UP. Run `pnpm spike cleanup`. If it says the same again, do this by hand:");
  left.forEach(({ todo }) => print(`  ! ${todo}`));
}

/** Runs one spike and always cleans up after it. True when it ran to the end and left nothing. */
export async function runSpike(world: World, spike: Spike, options: Options): Promise<boolean> {
  const { target, print, folders, ask, signal } = world;
  const release = lock(folders.state);
  try {
    const stamp = new Date(world.time.now()).toISOString().replace(/[:.]/g, "-");
    const raw = join(folders.raw, spike.name, stamp);
    const parts = await setUp(world, raw);
    const { journal, gate, recorder, time, fake } = parts;
    if (journal.open.length > 0) {
      throw new SpikeStop(
        `An earlier run left ${journal.open.length} thing(s) behind. Run \`pnpm spike cleanup\` first.`,
      );
    }
    const calls = spike.name === "S2" ? { ...parts.calls, readOnce: parts.readOnce } : parts.calls;
    const tracked = new Tracked(calls, journal, spike.name);
    const tools = { target, ask, gate, print, signal };
    const kit = new Kit(tools, calls, tracked, recorder, options, parts.kitTime, fake);

    print(`\n${spike.name}. ${spike.question}`);
    print(`Target: ${kit.place}`);
    print(`What it changes: ${spike.changes}`);
    print(`Time: about ${spike.minutes} min\n`);

    const at = new Date(time.now()).toISOString();
    let stoppedBy: string | null = null;
    try {
      await spike.run(kit);
    } catch (error) {
      stoppedBy = stopText(error);
      print(`\nSTOPPED: ${stoppedBy}`);
      recorder.addNote("Stopped by", stoppedBy);
    }

    let left: Left[] = [];
    if (journal.open.length > 0) {
      recorder.step = "cleaning up";
      print("\nCleaning up. Please wait, do not close the window.");
      left = await cleanUp({
        calls: parts.cleanUpCalls,
        journal,
        now: time.now,
        sleep: time.sleep,
      });
      if (left.length === 0) print("Everything this script made is gone.");
    }

    const clean = join(folders.clean, spike.name);
    const outcome = {
      spike,
      at,
      stoppedBy,
      isCleanedUp: left.length === 0,
      findings: kit.findings,
    };
    const saved = saveOutcome(clean, {
      ...outcome,
      target: target.isLocal ? "fake" : "real",
      calls: recorder.calls,
    });
    print(`\nRESULT of ${spike.name}`);
    kit.findings.forEach(({ question, answer, open }) =>
      print(`  ${open ? "?" : "="} ${question}: ${answer}`),
    );
    if (saved.differences.length > 0) {
      print("  Where ggLeap differs from our schemas:");
      saved.differences.forEach((line) => print(`  ~ ${line}`));
    }
    const where = target.isLocal ? clean : relative(process.cwd(), clean);
    reportLeft(print, left);
    kit.reminders.forEach((todo) => print(`\nDO THIS BY HAND: ${todo}`));
    if (!saved.isSaved) print("\nThis run found less, so the earlier result was kept.");
    // The last line, so that it also says when the script is done.
    print(`\nSaved in ${saved.isSaved ? where : relative(process.cwd(), raw)}`);
    return stoppedBy === null && left.length === 0;
  } finally {
    release();
  }
}

/** `pnpm spike cleanup`: undoes what an interrupted run left. */
export async function runCleanUp(world: World): Promise<boolean> {
  const { target, print, folders, ask, signal } = world;
  const release = lock(folders.state);
  try {
    const stamp = new Date(world.time.now()).toISOString().replace(/[:.]/g, "-");
    const parts = await setUp(world, join(folders.raw, "cleanup", stamp));
    const { journal, gate, recorder, time, fake } = parts;
    const tracked = new Tracked(parts.calls, journal, "cleanup");
    const kit = new Kit(
      { target, ask, gate, print, signal },
      parts.calls,
      tracked,
      recorder,
      {},
      parts.kitTime,
      fake,
    );
    print(`Target: ${kit.place}`);
    if (journal.open.length === 0) {
      print("Nothing to clean up.");
      return true;
    }
    const lines = journal.open.map((entry) => {
      if (entry.kind === "booking") return `delete our booking ${entry.code} (${entry.spike})`;
      if (entry.kind === "customer")
        return `delete our customer ${entry.username} (${entry.spike})`;
      if (entry.kind === "console-login") return "log the test customer out of the test console";
      if (entry.kind === "group") return "put the test customer back in the old user group";
      return `refund our top-up of ${entry.amount} ILS to the test customer, if it was paid`;
    });
    if (!(await kit.confirm(lines, {}))) {
      print("No yes, so nothing was changed.");
      return false;
    }
    const left = await cleanUp({
      calls: parts.cleanUpCalls,
      journal,
      now: time.now,
      sleep: time.sleep,
    });
    reportLeft(print, left);
    let isClean = true;
    for (const { key, todo } of left) {
      const typed = await kit.ask(
        `${todo}\nType "done" if you have checked this in ggLeap and it is fine now, or press Enter to keep it.`,
      );
      if (typed?.toLowerCase() === "done") journal.remove(key);
      else isClean = false;
    }
    print(
      isClean ? "Everything is cleaned up." : "Something is left. Run the clean-up again later.",
    );
    return isClean;
  } finally {
    release();
  }
}
