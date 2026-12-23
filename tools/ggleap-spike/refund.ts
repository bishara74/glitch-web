import type { GgLeapTransaction } from "../../src/server/ggleap/schemas";
import { explain, type Calls } from "./calls";
import { LOOK_AGAIN, type UndoTools, type Undone } from "./cleanup";
import type { EntryOf } from "./journal";
import { centerTime } from "./kit";

type TopUp = EntryOf<"top-up">;
type Sale = GgLeapTransaction;

const MOST_PAGES = 5;
/** ggLeap's clock and ours may differ by this much. */
const CLOCKS_DIFFER = 300_000;
/** A sale later than this is somebody else's. */
const LATEST_LANDING = 600_000;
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

/** Every transaction since then. Null when a part cannot be read, so nobody counts on it. */
async function salesSince({ read }: Calls, since: number): Promise<Sale[] | null> {
  const found: Sale[] = [];
  let PaginationToken: string | undefined;
  for (let page = 0; page < MOST_PAGES; page++) {
    const answer = await read("transactions/history", { Limit: 50, PaginationToken });
    if (!answer.ok) return null;
    const { Transactions, PaginationToken: next } = answer.data;
    found.push(...Transactions);
    const isPast = Transactions.some(({ Details }) => Date.parse(Details.DateTime) < since);
    if (isPast || !next) return found;
    PaginationToken = next;
  }
  return null;
}

/** Fits only a top-up of ours: the test customer, our amount, and not there before. */
const isOurTopUp =
  ({ user, amount, known, at }: TopUp, taken: readonly string[]) =>
  ({ TransactionUuid: id, Type, Details }: Sale): boolean => {
    if (!id || known.includes(id) || taken.includes(id)) return false;
    const after = Date.parse(Details.DateTime) - Date.parse(at);
    const isNew = after >= -CLOCKS_DIFFER && after <= LATEST_LANDING;
    return Type === "Sale" && Details.User?.Uuid === user && Details.TotalGross === amount && isNew;
  };

/** The sale of a top-up. The earliest that fits, because a later top-up knew the earlier one. */
export function findSale(
  sales: readonly Sale[],
  entry: TopUp,
  taken: readonly string[],
): Sale | undefined {
  if (entry.id) return sales.find(({ TransactionUuid }) => TransactionUuid === entry.id);
  return sales
    .filter(isOurTopUp(entry, taken))
    .toReversed()
    .toSorted((a, b) => Date.parse(a.Details.DateTime) - Date.parse(b.Details.DateTime))[0];
}

const isRefunded = (sales: readonly Sale[], { TransactionUuid: id, Status }: Sale): boolean =>
  Status === "Refunded" ||
  sales.some(({ Type, MainTransactionUuid }) => Type === "Refund" && MainTransactionUuid === id);

function whatToCheck({ amount, balanceBefore, at }: TopUp): string {
  return (
    `In the ggLeap admin, open the sales of the test customer from ${centerTime(new Date(at))} on. ` +
    `Is there a balance top-up of ${amount} ILS that is not refunded? Then refund it. ` +
    `The balance before this top-up was ${balanceBefore} ILS.`
  );
}

/** Refunds one sale of ours. The same id each time, so that a repeat cannot refund twice. */
async function refund({ calls }: UndoTools, entry: TopUp, sale: Sale): Promise<Undone> {
  const todo = whatToCheck(entry);
  if (!sale.TransactionUuid || !sale.Items) return todo;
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
  const sales = await salesSince(calls, Date.parse(entry.at) - CLOCKS_DIFFER);
  const now = sales && findSale(sales, entry, []);
  if (sales && now && isRefunded(sales, now)) return null;
  const after = await balanceOf(calls, entry.user);
  const hasDropped =
    before !== null && after !== null && cents(after) === cents(before - entry.amount);
  if (!answer.ok) return `${todo} (${explain(answer.error)})`;
  return hasDropped ? null : todo;
}

/**
 * Refunds a top-up. The sales in ggLeap's history decide, because the balance also moves when the
 * customer plays or another top-up is refunded. Without a sale it is gone only when nothing at all
 * speaks against that. Otherwise a person has to look.
 */
export async function undoTopUp(tools: UndoTools, entry: TopUp): Promise<Undone> {
  const { calls, journal, sleep } = tools;
  const todo = whatToCheck(entry);
  const others = journal.open.flatMap((item) =>
    item.kind === "top-up" && item.key !== entry.key && item.id ? [item.id] : [],
  );
  for (let look = 0; look < 2; look++) {
    if (look > 0) await sleep(LOOK_AGAIN);
    const sales = await salesSince(calls, Date.parse(entry.at) - CLOCKS_DIFFER);
    if (!sales) return `${todo} Or run the clean-up again.`;
    const sale = findSale(sales, entry, others);
    if (!sale?.TransactionUuid) continue;
    journal.setId(entry.key, sale.TransactionUuid);
    const left = isRefunded(sales, sale) ? null : await refund(tools, entry, sale);
    if (left === null) journal.topUpIsGone(entry.key, sale.TransactionUuid);
    return left;
  }
  // ggLeap said yes to it, so there must be a sale. Only a repeat may have been left out.
  if (entry.id || (entry.isClear && !entry.isRepeat)) return todo;
  const balance = await balanceOf(calls, entry.user);
  return balance !== null && cents(balance) === cents(entry.balanceBefore) ? null : todo;
}
