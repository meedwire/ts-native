import type { AnyMutation } from "./mutation.ts";
import type { AnyQuery } from "./query.ts";
import { hashKey, partialMatchKey } from "./key.ts";
import type { MutationFilters, QueryFilters } from "./types.ts";

export function matchQuery(filters: QueryFilters, query: AnyQuery): boolean {
  const { queryKey } = filters;
  if (queryKey !== undefined && !(filters.exact === true ? query.queryHash === hashKey(queryKey) : partialMatchKey(query.queryKey, queryKey))) return false;
  return matchRest(filters, query);
}
/** What the filters say besides the key. */
export function matchRest(filters: QueryFilters, query: AnyQuery): boolean {
  const { type, stale, fetchStatus, predicate } = filters;
  if (type !== undefined && type !== "all" && query.isActive() !== (type === "active")) return false;
  if (stale !== undefined && query.isStale() !== stale) return false;
  if (fetchStatus !== undefined && query.state.fetchStatus !== fetchStatus) return false;
  return predicate === undefined || predicate(query);
}

export function matchMutation(filters: MutationFilters, mutation: AnyMutation): boolean {
  const { mutationKey, status, predicate } = filters;
  if (mutationKey !== undefined) {
    const own = mutation.mutationKey;
    if (own === undefined || !(filters.exact === true ? hashKey(own) === hashKey(mutationKey) : partialMatchKey(own, mutationKey))) return false;
  }
  if (status !== undefined && mutation.state.status !== status) return false;
  return predicate === undefined || predicate(mutation);
}
