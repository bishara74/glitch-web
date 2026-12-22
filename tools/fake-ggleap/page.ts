import { invalid } from "./errors";

const PREFIX = "page-from-";

/** One page of a list. As in the spec, a full last page still has a token for an empty one. */
export function page<T>(all: readonly T[], size: number, token?: string) {
  const from = token === undefined ? 0 : Number(token.slice(PREFIX.length));
  if (token !== undefined && (!token.startsWith(PREFIX) || !Number.isInteger(from))) {
    throw invalid("PaginationToken", "The token is not valid");
  }
  const items = all.slice(from, from + size);
  return { items, next: items.length === size ? `${PREFIX}${from + size}` : null };
}
