import type { DataTag, QueryKey } from "./key.ts";
import type { InfiniteData, InfiniteQueryObserverOptions, MutationOptions, QueryObserverOptions } from "./types.ts";

/** The same options, with a key that knows what the query holds: `getQueryData(options.queryKey)` has its type and `setQueryData` accepts it. */
export function queryOptions<T, E = Error, S = T, const K extends QueryKey = QueryKey>(options: QueryObserverOptions<T, E, S, K>): QueryObserverOptions<T, E, S, K> & { readonly queryKey: K & DataTag<T> };
export function queryOptions<T, E, S, K extends QueryKey>(options: QueryObserverOptions<T, E, S, K>): QueryObserverOptions<T, E, S, K> {
  return options;
}
export function infiniteQueryOptions<TPage, E = Error, S = InfiniteData<TPage>, const K extends QueryKey = QueryKey, P = unknown>(
  options: InfiniteQueryObserverOptions<TPage, E, S, K, P>,
): InfiniteQueryObserverOptions<TPage, E, S, K, P> & { readonly queryKey: K & DataTag<InfiniteData<TPage, P>> };
export function infiniteQueryOptions<TPage, E, S, K extends QueryKey, P>(options: InfiniteQueryObserverOptions<TPage, E, S, K, P>): InfiniteQueryObserverOptions<TPage, E, S, K, P> {
  return options;
}
export function mutationOptions<T, E = Error, V = void, C = unknown>(options: MutationOptions<T, E, V, C>): MutationOptions<T, E, V, C> {
  return options;
}
/** For `placeholderData`: shows the data of the previous key until the new one comes. */
export function keepPreviousData<T>(previous: T | undefined): T | undefined {
  return previous;
}
