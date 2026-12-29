// The hooks that show queries. A component runs again only when something that it read from the result changes.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  type BaseQueryObserver, InfiniteQueryObserver, notifyManager, QueriesObserver, QueryObserver,
  type AnyQueryOptions, type CheckedQueries, type InfiniteData, type InfiniteQueryObserverOptions, type InfiniteQueryObserverResult, type ObserverConfig, type QueriesResults, type QueryClient,
  type QueryFilters, type QueryKey, type QueryObserverOptions, type QueryObserverResult, type ResultView,
} from "@meedwire/native-query";
import { useQueryClient } from "./client.ts";

interface Subscribed {
  /** `false` stops following the query, without a request and without running again: a screen under another one. */
  readonly subscribed?: boolean;
}
export interface UseQueryOptions<T, E = Error, S = T, K extends QueryKey = QueryKey> extends QueryObserverOptions<T, E, S, K>, Subscribed {}
export interface UseInfiniteQueryOptions<TPage, E = Error, S = InfiniteData<TPage>, K extends QueryKey = QueryKey, P = unknown> extends InfiniteQueryObserverOptions<TPage, E, S, K, P>, Subscribed {}
export type UseQueryResult<S, E = Error> = QueryObserverResult<S, E>;
export type UseInfiniteQueryResult<S, E = Error> = InfiniteQueryObserverResult<S, E>;

function nothing(): void {}

/** What a kind of query and another have in common. */
function useObserved<T, S, R extends ResultView<S>>(observer: BaseQueryObserver<T, S, R>, config: ObserverConfig<T, S>, follows: boolean): R {
  // Before `useSyncExternalStore`: it reads the result that this makes, where the request that will be made already is.
  const result = observer.getOptimisticResult(config, follows);
  useSyncExternalStore(useCallback((changed: () => void) => {
    const stop = follows ? observer.subscribe(notifyManager.batchCalls(changed)) : nothing;
    // What changed since the body ran.
    observer.updateResult();
    return stop;
  }, [observer, follows]), () => observer.getCurrentResult());
  // After each run: what the options read from outside may be another even when they are the same.
  useEffect(() => { observer.applyConfig(config); });
  return config.notifyOnChangeProps === undefined ? observer.trackResult(result) : result;
}

export function useQuery<T, E = Error, S = T, const K extends QueryKey = QueryKey>(options: UseQueryOptions<T, E, S, K>, client?: QueryClient): UseQueryResult<S, E> {
  const used = useQueryClient(client), [observer] = useState(() => new QueryObserver<T, E, S, K>(used, options));
  return useObserved(observer, observer.configOf(options), options.subscribed !== false);
}
export function useInfiniteQuery<TPage, E = Error, S = InfiniteData<TPage>, const K extends QueryKey = QueryKey, P = unknown>(
  options: UseInfiniteQueryOptions<TPage, E, S, K, P>, client?: QueryClient,
): UseInfiniteQueryResult<S, E> {
  const used = useQueryClient(client), [observer] = useState(() => new InfiniteQueryObserver<TPage, E, S, K, P>(used, options));
  return useObserved(observer, observer.configOf(options), options.subscribed !== false);
}

export interface UseQueriesOptions<Q extends readonly AnyQueryOptions[]> extends Subscribed { readonly queries: CheckedQueries<Q> }
export interface UseCombinedQueriesOptions<Q extends readonly AnyQueryOptions[], C> extends UseQueriesOptions<Q> {
  /** Makes one value of all the results. The component runs again only when that value changes. */
  readonly combine: (results: QueriesResults<Q>) => C;
}
export function useQueries<const Q extends readonly AnyQueryOptions[], C>(options: UseCombinedQueriesOptions<Q, C>, client?: QueryClient): C;
export function useQueries<const Q extends readonly AnyQueryOptions[]>(options: UseQueriesOptions<Q>, client?: QueryClient): QueriesResults<Q>;
export function useQueries<const Q extends readonly AnyQueryOptions[], C>(
  options: UseQueriesOptions<Q> & { readonly combine?: (results: QueriesResults<Q>) => C }, client?: QueryClient,
): C | QueriesResults<Q> | undefined {
  const used = useQueryClient(client), { queries, combine } = options, subscribed = options.subscribed !== false;
  const [observer] = useState(() => new QueriesObserver<Q, C>(used, queries, { combine }));
  const { tracked, combined } = observer.getOptimisticResult(queries, combine, subscribed);
  useSyncExternalStore(useCallback((changed: () => void) => (subscribed ? observer.subscribe(notifyManager.batchCalls(changed)) : nothing), [observer, subscribed]),
    () => observer.getCurrentResult());
  useEffect(() => { observer.setQueries(queries, { combine }); }, [observer, options]);
  const results = tracked();
  return combine === undefined ? results : combined(results);
}

/** How many queries are being asked now; with filters, of those. */
export function useIsFetching(filters?: QueryFilters, client?: QueryClient): number {
  const used = useQueryClient(client), cache = used.getQueryCache();
  return useSyncExternalStore(useCallback((changed: () => void) => cache.subscribe(notifyManager.batchCalls(changed)), [cache]), () => used.isFetching(filters));
}
