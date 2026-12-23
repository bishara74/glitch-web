import { explain } from "../calls";
import type { Kit, Spike } from "../kit";
import { pickCustomer, type TestCustomer } from "../pick";
import { balanceOf, latest } from "../refund";
import { SpikeStop } from "../target";

const AMOUNT = 1;

async function state(kit: Kit, user: string) {
  const balanceBefore = await balanceOf(kit.calls, user);
  const history = await latest(kit.calls);
  if (balanceBefore === null || !history) {
    throw new SpikeStop("The balance or the history cannot be read, so no money is moved.");
  }
  const known = history.flatMap(({ TransactionUuid }) => TransactionUuid ?? []);
  return { balanceBefore, known };
}

async function topUpOnce(kit: Kit, customer: TestCustomer, correlationId: string) {
  const before = await state(kit, customer.uuid);
  const input = { user: customer.uuid, amount: AMOUNT, correlationId, ...before };
  const answer = await kit.tracked.topUp(input);
  const balance = await balanceOf(kit.calls, customer.uuid);
  return { answer, before, rise: balance === null ? null : balance - before.balanceBefore };
}

async function run(kit: Kit): Promise<void> {
  const customer = await pickCustomer(kit);
  await kit.mustConfirm(
    [
      `add ${AMOUNT} ILS to the balance of ${customer.username}, as if paid in cash`,
      "refund it at the end. Both stay in the reports of ggLeap",
    ],
    { "users/add-balance": 1 },
  );
  const correlationId = crypto.randomUUID();
  kit.step("1 ILS, Cash, without an employee");
  const { answer, before, rise } = await topUpOnce(kit, customer, correlationId);
  if (!answer.ok) {
    kit.found("A top-up in Cash without EmployeeUuid", `refused: ${explain(answer.error)}`);
    kit.say("  If it asks for an employee, make the employee GLITCH Web in the admin and tell us.");
    return;
  }
  kit.found("A top-up in Cash without EmployeeUuid", `accepted, the balance rose by ${rise}`);

  kit.step("in the history");
  const history = (await latest(kit.calls)) ?? [];
  const place = history.findIndex(
    ({ TransactionUuid, Details }) =>
      TransactionUuid &&
      !before.known.includes(TransactionUuid) &&
      Details.User?.Uuid === customer.uuid,
  );
  const found = history[place];
  if (found) {
    const items = Object.values(found.Items ?? {}).map((item) => item.PredefinedProductType ?? "?");
    kit.found(
      "The top-up in transactions/history",
      `number ${place + 1} from the top, Type ${found.Type}, Status ${found.Status}, ` +
        `item type ${items.join(", ")}, ${found.CanBeRefunded ? "can" : "CANNOT"} be refunded, ` +
        `${found.Details.Employee ? "with" : "without"} an employee`,
    );
  } else kit.found("The top-up in transactions/history", "NOT THERE");

  const isYes = await kit.confirm(
    [
      "send the same top-up again with the same X-Correlation-Id",
      `if ggLeap does not notice, that adds ${AMOUNT} ILS more. It is refunded at the end too`,
    ],
    { "users/add-balance": 1 },
  );
  const question = "The same X-Correlation-Id twice";
  if (!isYes) return kit.stillOpen(question, "No yes, so it was not tried.");
  kit.step("the same top-up again");
  const again = await topUpOnce(kit, customer, correlationId);
  const reply = again.answer.ok ? "accepted" : `refused: ${explain(again.answer.error)}`;
  kit.found(
    question,
    `${reply}, the balance rose by ${again.rise}${again.rise === 0 ? ", so a repeat is SAFE" : ", so a repeat PAYS TWICE"}`,
  );
  kit.stillOpen(
    "PaymentMethod Card and Balance",
    "Not tried: the spec lists them, and each costs a sale.",
  );
}

export const s10: Spike = {
  name: "S10",
  question: "How does a top-up work, and does it show in the history?",
  changes: "adds 1 ILS to the test customer (2 ILS if you say yes twice) and refunds it",
  minutes: 4,
  run,
};
