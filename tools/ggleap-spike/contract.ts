import { differences } from "./differences";
import { Kit } from "./kit";
import { setUp, type World } from "./setup";
import { Tracked } from "./tracked";
import { explain } from "./calls";
import { pickCustomer } from "./pick";

/** `pnpm gg:contract`: every read we use, once, against our schemas. It cannot write. */
export async function runContract(world: World, customer?: string): Promise<boolean> {
  const { target, ask, print, signal } = world;
  const { calls, journal, gate, recorder, time, fake } = await setUp(world, null);
  const tracked = new Tracked(calls, journal, "contract");
  const tools = { target, ask, gate, print, signal };
  const kit = new Kit(tools, calls, tracked, recorder, { customer }, time, fake);
  print(`Contract check against ${kit.place}. It only reads.`);

  const { uuid } = await pickCustomer(kit);
  const today = new Date(time.now()).toISOString().slice(0, 10);
  const Start = new Date(Math.ceil(time.now() / 3_600_000) * 3_600_000).toISOString();
  const { read } = calls;
  const all = { ExpandMachines: true, ExpandConsoles: true };
  const checks = [
    () => read("machines/get-all", {}),
    () => read("consoles/get-all", {}),
    () => read("bookings/get-bookings", { Date: today, Days: 2, ...all }),
    () => read("bookings/get-available-machines", { Start, Duration: 60 }),
    () => read("users/check-username", { Username: "glitch_test" }),
    () => read("users/summaries", {}),
    () => read("transactions/history", { Limit: 50 }),
    () => read("transactions/search", { TimeFrameType: "Last7Days" as const, Limit: 50 }),
    () =>
      read("activity-logs/search", {
        "Actions[]": ["AdjustCoins" as const],
        TimeFrameType: "Last7Days" as const,
        Limit: 50,
      }),
    () => read("leaderboards/coins", { PageSize: 10 }),
    () => read("sessions/get-user-sessions", { UserUuid: uuid }),
    () => read("coins/all-balances", {}),
    () => read("coins/balance", { "UserUuids[]": [uuid] }),
    () => read("user-groups/list_v2", {}),
    () => read("pos/products/get-all", {}),
  ];
  const drift = new Set<string>();
  for (const check of checks) {
    const before = recorder.calls.length;
    const answer = await check();
    const last = recorder.calls.at(-1);
    const endpoint = last?.endpoint ?? "?";
    const found = recorder.calls.slice(before).flatMap(differences);
    found.forEach((line) => drift.add(line));
    if (!answer.ok && found.length === 0) drift.add(`${endpoint}: ${explain(answer.error)}`);
    print(`  ${answer.ok && found.length === 0 ? "ok  " : "DIFF"} ${endpoint}`);
  }
  if (drift.size === 0) {
    print(`No differences in ${checks.length + 1} calls.`);
    return true;
  }
  print("\nDifferences. Send these lines to the backend agent:");
  drift.forEach((line) => print(`  ~ ${line}`));
  return false;
}
