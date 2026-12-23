import { invalid } from "./errors";

/** One page of a list. As in the spec, a full last page still has a token for an empty one. */
export function page<T>(all: readonly T[], size: number, token?: string) {
  const from = token === undefined ? "0" : /^page-from-(\d{1,9})$/.exec(token)?.[1];
  if (from === undefined) throw invalid("PaginationToken", "The token is not valid");
  const items = all.slice(Number(from), Number(from) + size);
  return { items, next: items.length === size ? `page-from-${Number(from) + size}` : null };
}
