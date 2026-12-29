// What an app imports from `@tanstack/react-query`: the hooks, and all of `native-query`.
export { QueryClientContext, QueryClientProvider, useQueryClient, type QueryClientProviderProps } from "./client.ts";
export {
  useInfiniteQuery, useIsFetching, useQueries, useQuery, type UseCombinedQueriesOptions, type UseInfiniteQueryOptions, type UseInfiniteQueryResult, type UseQueriesOptions, type UseQueryOptions, type UseQueryResult,
} from "./queries.ts";
export { useIsMutating, useMutation, type UseMutateFunction, type UseMutationOptions, type UseMutationResult } from "./mutations.ts";
export { hashKey, partialMatchKey, type DataOfKey, type DataTag, type MutationKey, type QueryKey } from "@meedwire/native-query";
export { replaceEqualDeep } from "@meedwire/native-query";
export { timeoutManager, type TimeoutManager, type TimeoutProvider } from "@meedwire/native-query";
export { notifyManager, type NotifyManager } from "@meedwire/native-query";
export { focusManager, onlineManager, type FocusManager, type OnlineManager } from "@meedwire/native-query";
export { CancelledError, isCancelledError, type CancelOptions, type NetworkMode, type RetryDelayValue, type RetryValue } from "@meedwire/native-query";
export { matchMutation, matchQuery } from "@meedwire/native-query";
export type { AnyQuery, Query, QueryAction, QueryState } from "@meedwire/native-query";
export { QueryCache, type QueryCacheConfig, type QueryCacheNotifyEvent } from "@meedwire/native-query";
export type { AnyMutation, Mutation, MutationState } from "@meedwire/native-query";
export { MutationCache, type MutationCacheConfig, type MutationCacheNotifyEvent } from "@meedwire/native-query";
export { QueryClient, type DefaultOptions, type QueryClientConfig, type Updater } from "@meedwire/native-query";
export type { ObserverConfig } from "@meedwire/native-query";
export { QueryObserver, type BaseQueryObserver } from "@meedwire/native-query";
export { InfiniteQueryObserver } from "@meedwire/native-query";
export { QueriesObserver, type AnyQueryOptions, type CheckedQueries, type QueriesObserverOptions, type QueriesResults } from "@meedwire/native-query";
export { MutationObserver, type MutateFunction, type MutationObserverResult, type MutationOutcome } from "@meedwire/native-query";
export { infiniteQueryOptions, keepPreviousData, mutationOptions, queryOptions } from "@meedwire/native-query";
export type { InfiniteQueryObserverResult, QueryObserverResult, ResultView } from "@meedwire/native-query";
export { skipToken } from "@meedwire/native-query";
export type {
  EnsureQueryDataOptions, FetchDirection, FetchInfiniteQueryOptions, FetchOptions, FetchQueryOptions, FetchStatus, InfiniteData, InfiniteQueryFunctionContext, InfiniteQueryObserverOptions,
  InvalidateQueryFilters, MutateOptions, MutationDefaults, MutationFilters, MutationFunctionContext, MutationMeta, MutationOptions, MutationScope, MutationStatus, NotifyOnChangeProps,
  QueryDefaults, QueryFilters, QueryFunction, QueryFunctionContext, QueryMeta, QueryObserverOptions, QueryResultKey, QueryStatus, QueryTypeFilter, RefetchOn, RefetchOptions, SetDataOptions,
  SkipToken, StaleTime,
} from "@meedwire/native-query";
