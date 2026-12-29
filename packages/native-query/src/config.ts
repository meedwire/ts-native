import type { QueryKey } from "./key.ts";
import type { QueryCache } from "./query-cache.ts";
import { QueryContext, type Query, type QueryConfig, type QueryRun } from "./query.ts";
import { skipToken, type FetchQueryOptions, type NotifyOnChangeProps, type ObserveOptions, type QueryDefaults, type QueryObserverOptions, type RefetchOn, type StaleTime } from "./types.ts";

export interface PagesKnown {
  readonly next: boolean;
  readonly previous: boolean;
}
/** The options of an observer with the defaults already in. */
export interface ObserverConfig<T, S> extends QueryConfig<T> {
  readonly enabled: boolean | ((query: Query<T>) => boolean);
  readonly staleTime: StaleTime | ((query: Query<T>) => StaleTime);
  readonly refetchInterval: number | false | ((query: Query<T>) => number | false | undefined);
  readonly refetchIntervalInBackground: boolean;
  readonly refetchOnMount: RefetchOn | ((query: Query<T>) => RefetchOn);
  readonly refetchOnWindowFocus: RefetchOn | ((query: Query<T>) => RefetchOn);
  readonly refetchOnReconnect: RefetchOn | ((query: Query<T>) => RefetchOn);
  readonly retryOnMount: boolean;
  readonly notifyOnChangeProps: NotifyOnChangeProps | undefined;
  readonly select: ((data: T) => S) | undefined;
  readonly placeholderData: T | ((previous: T | undefined, query: Query<T> | undefined) => T | undefined) | undefined;
  /** Of an infinite query: which other pages there are. */
  readonly pagesOf: ((data: T | undefined) => PagesKnown) | undefined;
}
type ConfigSource<T, S> = Omit<FetchQueryOptions<T>, "queryFn"> & ObserveOptions<T, S>;
export interface RunSource<T> {
  readonly run: ((from: QueryRun<T>) => T | Promise<T>) | undefined;
  readonly isSkipped: boolean;
  readonly pagesOf: ((data: T | undefined) => PagesKnown) | undefined;
}

/** The options over the defaults. An option that is `undefined` is one that was not given. */
export function configOf<T, S>(options: ConfigSource<T, S>, source: RunSource<T>, defaults: QueryDefaults, cache: QueryCache): ObserverConfig<T, S> {
  const networkMode = options.networkMode ?? defaults.networkMode;
  return {
    queryKey: options.queryKey,
    queryHash: options.queryKeyHashFn === undefined ? cache.hashOf(options.queryKey) : options.queryKeyHashFn(options.queryKey),
    run: source.run,
    isSkipped: source.isSkipped,
    gcTime: options.gcTime ?? defaults.gcTime,
    retry: options.retry ?? defaults.retry,
    retryDelay: options.retryDelay ?? defaults.retryDelay,
    networkMode,
    meta: options.meta ?? defaults.meta,
    initialData: options.initialData,
    initialDataUpdatedAt: options.initialDataUpdatedAt,
    structuralSharing: options.structuralSharing ?? defaults.structuralSharing ?? true,
    enabled: source.isSkipped ? false : options.enabled ?? defaults.enabled ?? true,
    staleTime: options.staleTime ?? defaults.staleTime ?? 0,
    refetchInterval: options.refetchInterval ?? defaults.refetchInterval ?? false,
    refetchIntervalInBackground: options.refetchIntervalInBackground ?? defaults.refetchIntervalInBackground ?? false,
    refetchOnMount: options.refetchOnMount ?? defaults.refetchOnMount ?? true,
    refetchOnWindowFocus: options.refetchOnWindowFocus ?? defaults.refetchOnWindowFocus ?? true,
    refetchOnReconnect: options.refetchOnReconnect ?? defaults.refetchOnReconnect ?? networkMode !== "always",
    retryOnMount: options.retryOnMount ?? defaults.retryOnMount ?? true,
    notifyOnChangeProps: options.notifyOnChangeProps ?? defaults.notifyOnChangeProps,
    select: options.select,
    placeholderData: options.placeholderData,
    pagesOf: source.pagesOf,
  };
}
/** The later defaults over the earlier ones. */
export function mergeDefaults(under: QueryDefaults, over: QueryDefaults): QueryDefaults {
  return { ...under, ...over };
}

export function runOf<T, K extends QueryKey>(options: FetchQueryOptions<T, Error, K>, defaults: QueryDefaults): RunSource<T> {
  const { queryFn, queryKey } = options, meta = options.meta ?? defaults.meta;
  if (queryFn === undefined || queryFn === skipToken) return { run: undefined, isSkipped: queryFn === skipToken, pagesOf: undefined };
  return { run: (from) => queryFn(new QueryContext<K>(from.client, queryKey, meta, from.signal)), isSkipped: false, pagesOf: undefined };
}
export function queryConfig<T, S, K extends QueryKey>(options: QueryObserverOptions<T, Error, S, K>, defaults: QueryDefaults, cache: QueryCache): ObserverConfig<T, S> {
  return configOf<T, S>(options, runOf<T, K>(options, defaults), defaults, cache);
}
