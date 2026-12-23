import { coinActions } from "../../../src/server/ggleap/schemas";
import { explain } from "../calls";
import type { Kit, Spike } from "../kit";
import { pickConsole, pickCustomer } from "../pick";
import { plainName } from "../words";

async function coins(kit: Kit, user: string): Promise<number> {
  const answer = await kit.calls.read("coins/balance", { "UserUuids[]": [user] });
  return kit.need(answer, "read the coins").Balances[user] ?? 0;
}

async function lookForTotals(kit: Kit, user: string): Promise<void> {
  kit.step("coins of everybody");
  const all = await kit.calls.read("coins/all-balances", {});
  kit.found(
    "coins/all-balances",
    all.ok
      ? `${Object.keys(all.data.Balances).length} customers, one number each: the balance now, not a total`
      : explain(all.error),
  );
  const balance = await kit.calls.read("coins/balance", { "UserUuids[]": [user] });
  const isListed = balance.ok && user in balance.data.Balances;
  kit.found(
    "coins/balance with UserUuids[]",
    balance.ok
      ? `works, the test customer is ${isListed ? "" : "NOT "}in the answer`
      : explain(balance.error),
  );

  kit.step("coin leaderboard");
  const board = await kit.calls.read("leaderboards/coins", { PageSize: 10, Period: "Month" });
  kit.found(
    "leaderboards/coins",
    board.ok
      ? `${board.data.Leaderboard.Items.length} rows, by week or month only, so no total of all time`
      : explain(board.error),
  );

  kit.step("coins in the transactions");
  const search = { TimeFrameType: "ThisMonth" as const, Limit: 50 };
  const sales = await kit.calls.read("transactions/search", search);
  if (sales.ok) {
    const list = sales.data.Transactions ?? [];
    const withCoins = list.filter(({ Details }) => Details.TotalCoins).length;
    kit.found("Coins in transactions/search", `${withCoins} of ${list.length} sales name coins`);
  } else kit.found("Coins in transactions/search", explain(sales.error));

  kit.step("coins in the activity log");
  const log = await kit.calls.read("activity-logs/search", {
    "Actions[]": [...coinActions],
    TimeFrameType: "ThisMonth",
    Limit: 50,
  });
  if (log.ok) {
    const actions = [
      ...new Set(log.data.Entries.map(({ Action }) => plainName(Action ?? ""))),
    ].join(", ");
    kit.found("Coins in activity-logs", `${log.data.Entries.length} entries: ${actions || "none"}`);
  } else kit.found("Coins in activity-logs", explain(log.error));
}

async function run(kit: Kit): Promise<void> {
  const customer = await pickCustomer(kit);
  await lookForTotals(kit, customer.uuid);

  const device = await pickConsole(kit);
  const minutes = kit.options.minutes ?? 10;
  const question = `Coins for ${minutes} minutes on a console`;
  const isYes = await kit.confirm(
    [`log ${customer.username} in to ${device.Name} for ${minutes} minutes, then out again`],
    { "consoles/user-action": 1 },
  );
  if (!isYes) return kit.stillOpen(question, "No yes, so it was not tried.");

  kit.step("on the console");
  const before = await coins(kit, customer.uuid);
  kit.need(await kit.tracked.logInToConsole(device.Uuid, customer.uuid), "log in to the console");
  await kit.wait(minutes, "the test customer is on the console");
  const during = await coins(kit, customer.uuid);
  const out = { DeviceUuid: device.Uuid, UserUuid: customer.uuid, Action: "Logout" as const };
  kit.need(await kit.calls.write("consoles/user-action", out), "log out of the console");
  await kit.wait(1, "coins may come after the logout");
  const after = await coins(kit, customer.uuid);
  kit.found(question, `before ${before}, while on it ${during}, after the logout ${after}`);
}

export const s3: Spike = {
  name: "S3",
  question: "Does ggLeap know the coins a customer ever earned, and does a console give coins?",
  changes: "logs the test customer in to the test console for 10 minutes",
  minutes: 14,
  run,
};
