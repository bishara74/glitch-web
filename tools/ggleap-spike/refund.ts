import type { GgLeapTransaction } from "../../src/server/ggleap/schemas";
import { explain, type Calls } from "./calls";
import type { UndoTools, Undone } from "./cleanup";
import type { EntryOf } from "./journal";

type TopUp = EntryOf<"top-up">;

export async function balanceOf({ read }: Calls, Uuid: string): Promise<number | null> {
  const answer = await read("users/user-details", { Uuid });
  return answer.ok ? (answer.data.User?.Balance ?? null) : null;
}

/** The newest transactions of the center. */
export async function latest({ read }: Calls): Promise<GgLeapTransaction[] | null> {
  const answer = await read("transactions/history", { Limit: 50 });
  return answer.ok ? answer.data.Transactions : null;
}

/** Fits only a top-up of ours: the test customer, our amount, and not there before. */
export const isOurTopUp =
  ({ user, amount, known, at }: TopUp) =>
  (transaction: GgLeapTransaction): boolean => {
    const { TransactionUuid: id, Type, Details } = transaction;
    if (!id || known.includes(id)) return false;
    const isNew = Date.parse(Details.DateTime) >= Date.parse(at) - 300_000;
    return Type === "Sale" && Details.User?.Uuid === user && Details.TotalGross === amount && isNew;
  };

const cents = (amount: number) => Math.round(amount * 100);

/** Refunds a top-up, once, and only after it was found in ggLeap's history. */
export async function undoTopUp({ calls, journal }: UndoTools, entry: TopUp): Promise<Undone> {
  const { user, amount, balanceBefore } = entry;
  const todo =
    `Look at the balance of the test customer in the ggLeap admin. It was ${balanceBefore} ILS ` +
    `before this test. Refund ${amount} ILS if it is higher.`;
  const now = await balanceOf(calls, user);
  if (now === null) return todo;
  // Never paid, or already refunded.
  if (cents(now) <= cents(balanceBefore)) return null;

  const history = await latest(calls);
  if (!history) return todo;
  // The earliest one that fits: a second top-up of ours knew this one, but not the other way round.
  const [ours] = history
    .filter(entry.id ? ({ TransactionUuid }) => TransactionUuid === entry.id : isOurTopUp(entry))
    .filter(({ Status }) => Status === "Paid")
    .toReversed()
    .toSorted((a, b) => Date.parse(a.Details.DateTime) - Date.parse(b.Details.DateTime));
  // The balance is still higher, so without a transaction of ours a person has to look.
  if (!ours?.TransactionUuid || !ours.Items) return todo;
  journal.setId(entry.key, ours.TransactionUuid);

  const Cart = Object.fromEntries(
    Object.entries(ours.Items).map(([key, item]) => [key, item.Quantity]),
  );
  const refund = { TransactionUuid: ours.TransactionUuid, Cart, PartialRefundAmounts: {} };
  const { write } = calls;
  let answer = await write("transactions/refund", refund, crypto.randomUUID());
  // Refused before anything happened. It may want to know where the money goes.
  if (!answer.ok && answer.error.kind === "validation" && !answer.error.outcome) {
    const named = { ...refund, RefundSource: "Cash" as const };
    answer = await write("transactions/refund", named, crypto.randomUUID());
  }
  const after = await balanceOf(calls, user);
  if (after !== null && cents(after) === cents(now - amount)) return null;
  return answer.ok ? todo : `${todo} (${explain(answer.error)})`;
}
