import type { Kit, Spike } from "../kit";

const TICK = 30_000;

/** The value that `share` of the list does not go over. */
export function percentile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? 0;
}

async function run(kit: Kit): Promise<void> {
  const minutes = kit.options.minutes ?? 60;
  const ticks = Math.max(1, Math.round((minutes * 60_000) / TICK));
  kit.step(`every 30 s for ${minutes} minutes`);
  kit.say("  Keep this computer awake. Ctrl+C stops it and keeps what was measured.");
  const totals: number[] = [];
  let failed = 0;
  const first = kit.time.now();
  for (let tick = 0; tick < ticks; tick++) {
    const start = kit.time.now();
    const from = kit.recorder.calls.length;
    const [machines, consoles] = await Promise.all([
      kit.calls.read("machines/get-all", {}),
      kit.calls.read("consoles/get-all", {}),
    ]);
    if (machines.ok && consoles.ok) {
      // The two calls run side by side, so the slower one counts.
      totals.push(Math.max(...kit.recorder.calls.slice(from).map(({ ms }) => ms)));
    } else failed += 1;
    if ((tick + 1) % 10 === 0) kit.say(`  ${tick + 1} of ${ticks}`);
    const next = first + (tick + 1) * TICK;
    if (tick + 1 < ticks) await kit.time.sleep(Math.max(0, next - kit.time.now()));
    if (kit.isStopped) break;
    if (kit.time.now() - start > 10 * TICK) kit.say("  A long gap. Did the computer sleep?");
  }
  const ms = (share: number) => `${percentile(totals, share)} ms`;
  if (totals.length === 0) kit.stillOpen("Both reads together", "Every try failed.");
  else {
    kit.found(
      "Both reads together",
      `half within ${ms(0.5)}, 95% within ${ms(0.95)}, slowest ${ms(1)}, ${totals.length} tries`,
    );
  }
  kit.found("Failed tries", `${failed} of ${totals.length + failed}`);
  kit.stillOpen(
    "The clock in Supabase (pg_net)",
    "It needs the Supabase project. T-012's gg_sync_state shows it once the clock runs.",
  );
}

export const s6: Spike = {
  name: "S6",
  question: "Can we read the PCs and consoles every 30 seconds?",
  changes: "nothing. It only reads",
  minutes: 60,
  run,
};
