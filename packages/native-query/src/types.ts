import type { QueryClient } from "./client.ts";
import type { DataTag, MutationKey, QueryKey } from "./key.ts";
import type { AnyMutation } from "./mutation.ts";
import type { AnyQuery, Query } from "./query.ts";
import type { CancelOptions, NetworkMode, RetryDelayValue, RetryValue } from "./retryer.ts";

/** What `meta` holds. A program says it once, with `declare module`. */
export interface QueryMeta {}
export interface MutationMeta {}

export type QueryStatus = "pending" | "error" | "success";
export type FetchStatus = "fetching" | "paused" | "idle";
export type MutationStatus = "idle" | "pending" | "success" | "error";
export type FetchDirection = "forward" | "backward";
/** `"static"`: never stale, not even by `invalidateQueries`. */
export type StaleTime = number | "static";
export type RefetchOn = boolean | "always";

/** In the place of a `queryFn`: the query does not run, and its type is still known. */
export const skipToken: unique symbol = Symbol("skipToken");
export type SkipToken = typeof skipToken;

/** What a `queryFn` gets. Reading `signal` says that the request may be cancelled when nobody waits for it. */
export interface QueryFunctionContext<K extends QueryKey = QueryKey> {
  readonly client: QueryClient;
  readonly queryKey: K;
  readonly meta: QueryMeta | undefined;
  get signal(): AbortSignal;
}
export interface InfiniteQueryFunctionContext<K extends QueryKey = QueryKey, P = unknown> extends QueryFunctionContext<K> {
  readonly pageParam: P;
  readonly direction: FetchDirection;
}
export type QueryFunction<T, K extends QueryKey = QueryKey> = (context: QueryFunctionContext<K>) => T | Promise<T>;

export interface InfiniteData<TPage, P = unknown> {
  readonly pages: TPage[];
  readonly pageParams: P[];
}

/** The options that do not speak of the type of the data: the ones that may be a default. */
export interface QueryDefaults {
  readonly gcTime?: number;
  readonly retry?: RetryValue;
  readonly retryDelay?: RetryDelayValue;
  readonly networkMode?: NetworkMode;
  readonly meta?: QueryMeta;
  readonly structuralSharing?: boolean;
  readonly enabled?: boolean | ((query: AnyQuery) => boolean);
  readonly staleTime?: StaleTime | ((query: AnyQuery) => StaleTime);
  readonly refetchInterval?: number | false | ((query: AnyQuery) => number | false | undefined);
  readonly refetchIntervalInBackground?: boolean;
  readonly refetchOnMount?: RefetchOn | ((query: AnyQuery) => RefetchOn);
  readonly refetchOnWindowFocus?: RefetchOn | ((query: AnyQuery) => RefetchOn);
  readonly refetchOnReconnect?: RefetchOn | ((query: AnyQuery) => RefetchOn);
  readonly retryOnMount?: boolean;
  readonly notifyOnChangeProps?: NotifyOnChangeProps;
}

/** The options of a request: its key, how to make it and how long it is good for. */
export interface FetchQueryOptions<T, E = Error, K extends QueryKey = QueryKey> {
  readonly queryKey: K;
  readonly queryFn?: QueryFunction<T, K> | SkipToken;
  readonly queryKeyHashFn?: (key: QueryKey) => string;
  readonly staleTime?: StaleTime | ((query: Query<T>) => StaleTime);
  readonly gcTime?: number;
  readonly retry?: RetryValue;
  readonly retryDelay?: RetryDelayValue;
  readonly networkMode?: NetworkMode;
  readonly meta?: QueryMeta;
  readonly initialData?: T | (() => T | undefined);
  readonly initialDataUpdatedAt?: number | (() => number | undefined);
  readonly structuralSharing?: boolean | ((previous: T | undefined, next: T) => T);
}
export interface EnsureQueryDataOptions<T, E = Error, K extends QueryKey = QueryKey> extends FetchQueryOptions<T, E, K> {
  /** Also asks again, without waiting, when what there is is stale. */
  readonly revalidateIfStale?: boolean;
}

/** What an observer adds: when to ask again and what to show. */
export interface ObserveOptions<T, S = T> {
  readonly enabled?: boolean | ((query: Query<T>) => boolean);
  readonly refetchInterval?: number | false | ((query: Query<T>) => number | false | undefined);
  readonly refetchIntervalInBackground?: boolean;
  readonly refetchOnMount?: RefetchOn | ((query: Query<T>) => RefetchOn);
  readonly refetchOnWindowFocus?: RefetchOn | ((query: Query<T>) => RefetchOn);
  readonly refetchOnReconnect?: RefetchOn | ((query: Query<T>) => RefetchOn);
  readonly retryOnMount?: boolean;
  readonly notifyOnChangeProps?: NotifyOnChangeProps;
  readonly select?: (data: T) => S;
  readonly placeholderData?: NoInfer<T> | ((previous: NoInfer<T> | undefined, query: Query<NoInfer<T>> | undefined) => NoInfer<T> | undefined);
}
export interface QueryObserverOptions<T, E = Error, S = T, K extends QueryKey = QueryKey> extends FetchQueryOptions<T, E, K>, ObserveOptions<T, S> {}

/** How the pages of an infinite query follow one another. `null` and `undefined` say that there is no other page. */
export interface PagesOptions<TPage, P> {
  readonly initialPageParam: P;
  readonly getNextPageParam: (lastPage: TPage, pages: TPage[], lastPageParam: P, pageParams: P[]) => P | undefined | null;
  readonly getPreviousPageParam?: (firstPage: TPage, pages: TPage[], firstPageParam: P, pageParams: P[]) => P | undefined | null;
  readonly maxPages?: number;
}
export interface InfiniteSource<TPage, P, K extends QueryKey = QueryKey> extends PagesOptions<TPage, P> {
  readonly queryKey: K;
  readonly queryFn?: ((context: InfiniteQueryFunctionContext<K, P>) => TPage | Promise<TPage>) | SkipToken;
}
export interface FetchInfiniteQueryOptions<TPage, E = Error, K extends QueryKey = QueryKey, P = unknown> extends InfiniteSource<TPage, P, K>, Omit<FetchQueryOptions<InfiniteData<TPage, P>, E, K>, "queryFn"> {
  /** How many pages to ask for the first time. */
  readonly pages?: number;
}
export interface InfiniteQueryObserverOptions<TPage, E = Error, S = InfiniteData<TPage>, K extends QueryKey = QueryKey, P = unknown>
  extends InfiniteSource<TPage, P, K>, Omit<FetchQueryOptions<InfiniteData<TPage, P>, E, K>, "queryFn">, ObserveOptions<InfiniteData<TPage, P>, S> {}

/** The properties of a result, by name. */
export type QueryResultKey =
  | "status" | "fetchStatus" | "data" | "dataUpdatedAt" | "error" | "errorUpdatedAt" | "errorUpdateCount" | "failureCount" | "failureReason"
  | "isPending" | "isSuccess" | "isError" | "isLoading" | "isInitialLoading" | "isFetching" | "isRefetching" | "isPaused" | "isLoadingError" | "isRefetchError"
  | "isFetched" | "isFetchedAfterMount" | "isPlaceholderData" | "isStale" | "isEnabled" | "refetch"
  | "hasNextPage" | "hasPreviousPage" | "isFetchingNextPage" | "isFetchingPreviousPage" | "isFetchNextPageError" | "isFetchPreviousPageError"
  | "fetchNextPage" | "fetchPreviousPage";
export type NotifyOnChangeProps = "all" | readonly QueryResultKey[] | (() => "all" | readonly QueryResultKey[] | undefined);

export interface RefetchOptions {
  /** Whether a request in progress is left for a new one. Default: yes. */
  readonly cancelRefetch?: boolean;
  /** Whether the promise fails with the request. Default: no. */
  readonly throwOnError?: boolean;
}
export interface FetchOptions extends RefetchOptions {
  readonly direction?: FetchDirection;
  /** The first request of an infinite query: how many pages. */
  readonly pages?: number;
}
export interface SetDataOptions {
  readonly updatedAt?: number;
}

export type QueryTypeFilter = "all" | "active" | "inactive";
export interface QueryFilters {
  readonly queryKey?: QueryKey;
  /** Only the query of this very key, not the ones whose key begins with it. */
  readonly exact?: boolean;
  readonly type?: QueryTypeFilter;
  readonly stale?: boolean;
  readonly fetchStatus?: FetchStatus;
  readonly predicate?: (query: AnyQuery) => boolean;
}
export interface InvalidateQueryFilters extends QueryFilters {
  readonly refetchType?: QueryTypeFilter | "none";
}
export type { CancelOptions, DataTag };

export interface MutationFunctionContext {
  readonly client: QueryClient;
  readonly meta: MutationMeta | undefined;
  readonly mutationKey: MutationKey | undefined;
}
export interface MutationScope {
  /** Mutations of the same scope run one after another. */
  readonly id: string;
}
/** The options that do not speak of the types of a mutation: the ones that may be a default. */
export interface MutationDefaults {
  readonly retry?: RetryValue;
  readonly retryDelay?: RetryDelayValue;
  readonly networkMode?: NetworkMode;
  readonly gcTime?: number;
  readonly scope?: MutationScope;
  readonly meta?: MutationMeta;
  readonly onSuccess?: (data: unknown, variables: unknown, onMutateResult: unknown, context: MutationFunctionContext) => unknown;
  readonly onError?: (error: Error, variables: unknown, onMutateResult: unknown, context: MutationFunctionContext) => unknown;
  readonly onSettled?: (data: unknown, error: Error | null, variables: unknown, onMutateResult: unknown, context: MutationFunctionContext) => unknown;
}
/** What to do with the answer. In `onError` and `onSettled`, `onMutateResult` is `undefined` when `onMutate` did not get to its end. */
export interface MutateOptions<T, E = Error, V = void, C = unknown> {
  readonly onSuccess?: (data: T, variables: V, onMutateResult: C | undefined, context: MutationFunctionContext) => unknown;
  readonly onError?: (error: Error, variables: V, onMutateResult: C | undefined, context: MutationFunctionContext) => unknown;
  readonly onSettled?: (data: T | undefined, error: Error | null, variables: V, onMutateResult: C | undefined, context: MutationFunctionContext) => unknown;
}
export interface MutationOptions<T, E = Error, V = void, C = unknown> extends MutateOptions<T, E, V, C> {
  readonly mutationFn?: (variables: V, context: MutationFunctionContext) => T | Promise<T>;
  readonly mutationKey?: MutationKey;
  /** Runs before the request. What it returns, usually how to undo it, goes to the others. */
  readonly onMutate?: (variables: V, context: MutationFunctionContext) => C | Promise<C>;
  readonly retry?: RetryValue;
  readonly retryDelay?: RetryDelayValue;
  readonly networkMode?: NetworkMode;
  readonly gcTime?: number;
  readonly scope?: MutationScope;
  readonly meta?: MutationMeta;
}
export interface MutationFilters {
  readonly mutationKey?: MutationKey;
  readonly exact?: boolean;
  readonly status?: MutationStatus;
  readonly predicate?: (mutation: AnyMutation) => boolean;
}
