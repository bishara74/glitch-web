import type { GgLeapTransaction } from "../../src/server/ggleap/schemas";
import type { Calls } from "./calls";
import { LATEST_LANDING, type EntryOf, type Journal } from "./journal";

export type TopUp = EntryOf<"top-up">;
export type Sale = GgLeapTransaction;

const MOST_PAGES = 5;
/** ggLeap's clock and ours may differ by this much. */
const CLOCKS_DIFFER = 300_000;

/** Every transaction since a top-up. Null when a part cannot be read, so nobody counts on it. */
export async function salesSince({ read }: Calls, { at }: TopUp): Promise<Sale[] | null> {
  const since = Date.parse(at) - CLOCKS_DIFFER;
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

export const isRefunded = (
  sales: readonly Sale[],
  { TransactionUuid: id, Status }: Sale,
): boolean =>
  Status === "Refunded" ||
  sales.some(({ Type, MainTransactionUuid }) => Type === "Refund" && MainTransactionUuid === id);

const openTopUps = (journal: Journal): TopUp[] =>
  journal.open.filter((entry) => entry.kind === "top-up").toReversed();

/** Fits a top-up: its own sale, or while we do not know that one, all that could be it. */
export function fitting(sales: readonly Sale[], entry: TopUp, journal: Journal): Sale[] {
  if (entry.id) return sales.filter(({ TransactionUuid }) => TransactionUuid === entry.id);
  const taken = openTopUps(journal).map(({ id }) => id);
  return sales.filter(({ TransactionUuid: id, Type, Details }) => {
    if (!id || entry.known.includes(id) || taken.includes(id)) return false;
    const after = Date.parse(Details.DateTime) - Date.parse(entry.at);
    const isNew = after >= -CLOCKS_DIFFER && after <= LATEST_LANDING;
    const isSame = Details.User?.Uuid === entry.user && Details.TotalGross === entry.amount;
    return Type === "Sale" && isSame && isNew;
  });
}

/**
 * Writes down which sale belongs to which top-up. Staff can make the same top-up at the same time,
 * so only when ggLeap confirmed all of ours and there is exactly one sale for each.
 */
export function claimSales(sales: readonly Sale[], journal: Journal): void {
  const ours = openTopUps(journal).filter(({ id }) => !id);
  if (ours.some(({ isClear }) => !isClear)) return;
  const found = sales
    .filter((sale) => ours.some((entry) => fitting([sale], entry, journal).length > 0))
    .toReversed()
    .toSorted((a, b) => Date.parse(a.Details.DateTime) - Date.parse(b.Details.DateTime));
  if (found.length !== ours.length) return;
  const pairs = ours.map((entry, i) => ({
    key: entry.key,
    id: fitting(found.slice(i, i + 1), entry, journal)[0]?.TransactionUuid,
  }));
  if (pairs.every(({ id }) => id)) pairs.forEach(({ key, id }) => id && journal.setId(key, id));
}
