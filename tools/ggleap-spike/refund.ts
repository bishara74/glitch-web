import type { Calls } from "./calls";
import {
  forAPerson,
  LOOK_AGAIN,
  mayStillLand,
  TOO_EARLY,
  type UndoTools,
  type Undone,
} from "./cleanup";
import { saleText } from "./look";
import { claimSales, fitting, isRefunded, salesSince, type Sale, type TopUp } from "./sales";

const cents = (amount: number) => Math.round(amount * 100);

export async function balanceOf({ read }: Calls, Uuid: string): Promise<number | null> {
  const answer = await read("users/user-details", { Uuid });
  return answer.ok ? (answer.data.User?.Balance ?? null) : null;
}

/** The newest transactions of the center. */
export async function latest({ read }: Calls): Promise<Sale[] | null> {
  const answer = await read("transactions/history", { Limit: 50 });
  return answer.ok ? answer.data.Transactions : null;
}

/** Refunds one sale of ours. The same id each time, so that a repeat cannot refund twice. */
async function refund(tools: UndoTools, entry: TopUp, sale: Sale): Promise<Undone> {
  const { calls, journal } = tools;
  if (!sale.TransactionUuid || !sale.Items) return forAPerson(tools, entry);
  const before = await balanceOf(calls, entry.user);
  const Cart = Object.fromEntries(
    Object.entries(sale.Items).map(([key, item]) => [key, item.Quantity]),
  );
  const input = { TransactionUuid: sale.TransactionUuid, Cart, PartialRefundAmounts: {} };
  let answer = await calls.write("transactions/refund", input, entry.refundId);
  // Refused before anything happened. It may want to know where the money goes.
  if (!answer.ok && answer.error.kind === "validation" && !answer.error.outcome) {
    const named = { ...input, RefundSource: "Cash" as const };
    answer = await calls.write("transactions/refund", named, `${entry.refundId}-cash`);
  }
  const sales = await salesSince(calls, entry);
  const now = sales && fitting(sales, entry, journal)[0];
  if (sales && now && isRefunded(sales, now)) return null;
  if (!answer.ok) return forAPerson(tools, entry, answer);
  const after = await balanceOf(calls, entry.user);
  const hasDropped =
    before !== null && after !== null && cents(after) === cents(before - entry.amount);
  return hasDropped ? null : forAPerson(tools, entry);
}

/**
 * Refunds a top-up. The sales in ggLeap's history decide, because the balance also moves when the
 * customer plays or another top-up is refunded. When it is not certain which sale is ours, or
 * whether there is one, a person has to look.
 */
export async function undoTopUp(tools: UndoTools, entry: TopUp): Promise<Undone> {
  const { calls, journal, sleep } = tools;
  let found: Sale[] = [];
  let paid: Sale[] = [];
  for (let look = 0; look < 2; look++) {
    if (look > 0) await sleep(LOOK_AGAIN);
    const sales = await salesSince(calls, entry);
    if (!sales) return forAPerson(tools, entry);
    claimSales(sales, journal);
    found = fitting(sales, entry, journal);
    paid = found.filter((sale) => !isRefunded(sales, sale));
    const [sale] = found;
    if (!entry.id || !sale) continue;
    const left = paid.length === 0 ? null : await refund(tools, entry, sale);
    if (left === null) journal.topUpIsGone(entry.key, entry.id);
    return left;
  }
  if (mayStillLand(tools, entry)) {
    const early =
      paid.length === 0
        ? TOO_EARLY
        : `ggLeap did not answer. These top-ups could be ours: ${paid.map(saleText).join("; ")}. ` +
          "Run `pnpm spike cleanup` in 10 minutes. It asks you about them then.";
    return { entry, early, steps: [] };
  }
  if (paid.length > 0) return forAPerson(tools, entry, { sales: paid });
  // ggLeap said yes to it, so there must be a sale. Only a repeat may have been left out.
  if (entry.id || (entry.isClear && !entry.isRepeat)) return forAPerson(tools, entry);
  const balance = await balanceOf(calls, entry.user);
  const isAsBefore = balance !== null && cents(balance) === cents(entry.balanceBefore);
  return isAsBefore ? null : forAPerson(tools, entry);
}
