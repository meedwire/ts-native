import { Map } from "native:map";
import { Set } from "native:set";
import { mergeDefaults, queryConfig, type ObserverConfig } from "./config.ts";
import { focusManager, onlineManager } from "./environment.ts";
import { infiniteFetchConfig } from "./infinite.ts";
import { hashKey, partialMatchKey, type DataOfKey, type DataTag, type MutationKey, type QueryKey } from "./key.ts";
import { MutationCache } from "./mutation-cache.ts";
import { notifyManager } from "./notify.ts";
import type { AnyQuery, QueryState } from "./query.ts";
import { QueryCache, trustedQuery } from "./query-cache.ts";
import { ignore, type CancelOptions } from "./retryer.ts";
import type {
  EnsureQueryDataOptions, FetchInfiniteQueryOptions, FetchQueryOptions, InfiniteData, InvalidateQueryFilters, MutationDefaults, MutationFilters, QueryDefaults, QueryFilters,
  RefetchOptions, SetDataOptions,
} from "./types.ts";

export interface DefaultOptions {
  readonly queries?: QueryDefaults;
  readonly mutations?: MutationDefaults;
}
export interface QueryClientConfig {
  readonly queryCache?: QueryCache;
  readonly mutationCache?: MutationCache;
  readonly defaultOptions?: DefaultOptions;
}
interface KeyDefaults<TDefaults> {
  readonly key: QueryKey;
  readonly defaults: TDefaults;
}
const NO_DEFAULTS: QueryDefaults = {}, FETCH_DEFAULTS: QueryDefaults = { retry: false };
export type Updater<T> = T | undefined | ((previous: T | undefined) => T | undefined);
function isUpdater<T>(value: Updater<T>): value is (previous: T | undefined) => T | undefined {
  return typeof value === "function";
}

/** The door to the caches: asks, reads, writes and throws away. */
export class QueryClient {
  readonly #queryCache: QueryCache;
  readonly #mutationCache: MutationCache;
  #defaults: DefaultOptions;
  readonly #queryDefaults = new Map<string, KeyDefaults<QueryDefaults>>();
  readonly #mutationDefaults = new Map<string, KeyDefaults<MutationDefaults>>();
  #mounts = 0;
  #stopFocus: (() => void) | undefined = undefined;
  #stopOnline: (() => void) | undefined = undefined;

  constructor(config: QueryClientConfig = {}) {
    this.#queryCache = config.queryCache ?? new QueryCache();
    this.#mutationCache = config.mutationCache ?? new MutationCache();
    this.#defaults = config.defaultOptions ?? {};
  }
  /** Begins to follow the focus and the network; one `unmount` for each. */
  mount(): void {
    this.#mounts += 1;
    if (this.#mounts !== 1) return;
    this.#stopFocus = focusManager.subscribe((focused) => {
      if (focused) this.resumePausedMutations().then(() => this.#queryCache.onFocus());
    });
    this.#stopOnline = onlineManager.subscribe((online) => {
      if (online) this.resumePausedMutations().then(() => this.#queryCache.onOnline());
    });
  }
  unmount(): void {
    this.#mounts -= 1;
    if (this.#mounts !== 0) return;
    this.#stopFocus?.();
    this.#stopFocus = undefined;
    this.#stopOnline?.();
    this.#stopOnline = undefined;
  }

  isFetching(filters: QueryFilters = {}): number {
    return this.#queryCache.findAll({ ...filters, fetchStatus: "fetching" }).length;
  }
  isMutating(filters: MutationFilters = {}): number {
    return this.#mutationCache.findAll({ ...filters, status: "pending" }).length;
  }

  /** What there is under a key, asking for nothing. The type comes with the key that `queryOptions()` made; for any other key it is `unknown`. */
  getQueryData<K extends QueryKey>(queryKey: K): DataOfKey<K> | undefined {
    return this.getQueryState(queryKey)?.data;
  }
  getQueryState<K extends QueryKey>(queryKey: K): QueryState<DataOfKey<K>> | undefined {
    return trustedQuery<DataOfKey<K>>(this.#queryCache.of(queryKey))?.state;
  }
  getQueriesData(filters: QueryFilters): [QueryKey, unknown][] {
    return this.#queryCache.findAll(filters).map((query) => [query.queryKey, query.state.data]);
  }
  /** Puts data under a key that `queryOptions()` made. An updater that answers `undefined` changes nothing. */
  setQueryData<T>(queryKey: QueryKey & DataTag<T>, updater: Updater<NoInfer<T>>, options?: SetDataOptions): T | undefined {
    const data = isUpdater<T>(updater) ? updater(this.getQueryData(queryKey)) : updater;
    if (data === undefined) return undefined;
    const known = trustedQuery<T>(this.#queryCache.of(queryKey));
    const query = known ?? this.#queryCache.build<T>(this, queryConfig<T, T, QueryKey>({ queryKey }, this.getQueryDefaults(queryKey), this.#queryCache));
    return query.setData(data, options?.updatedAt);
  }

  /** Asks, unless there is an answer that is not stale. Does not try again by itself, unless told to. */
  fetchQuery<T, E = Error, K extends QueryKey = QueryKey>(options: FetchQueryOptions<T, E, K>): Promise<T> {
    return this.#fetch<T>(queryConfig<T, T, K>(options, this.#fetchDefaults(options.queryKey), this.#queryCache));
  }
  fetchInfiniteQuery<TPage, E = Error, K extends QueryKey = QueryKey, P = unknown>(options: FetchInfiniteQueryOptions<TPage, E, K, P>): Promise<InfiniteData<TPage, P>> {
    return this.#fetch(infiniteFetchConfig<TPage, P, K>(options, this.#fetchDefaults(options.queryKey), this.#queryCache), options.pages);
  }
  prefetchQuery<T, E = Error, K extends QueryKey = QueryKey>(options: FetchQueryOptions<T, E, K>): Promise<void> {
    return this.fetchQuery(options).then(ignore, ignore);
  }
  prefetchInfiniteQuery<TPage, E = Error, K extends QueryKey = QueryKey, P = unknown>(options: FetchInfiniteQueryOptions<TPage, E, K, P>): Promise<void> {
    return this.fetchInfiniteQuery(options).then(ignore, ignore);
  }
  /** What there is, however old; asks only if there is nothing. */
  ensureQueryData<T, E = Error, K extends QueryKey = QueryKey>(options: EnsureQueryDataOptions<T, E, K>): Promise<T> {
    return this.#ensure<T>(queryConfig<T, T, K>(options, this.#fetchDefaults(options.queryKey), this.#queryCache), options.revalidateIfStale === true);
  }
  ensureInfiniteQueryData<TPage, E = Error, K extends QueryKey = QueryKey, P = unknown>(options: FetchInfiniteQueryOptions<TPage, E, K, P> & { readonly revalidateIfStale?: boolean }): Promise<InfiniteData<TPage, P>> {
    return this.#ensure(infiniteFetchConfig<TPage, P, K>(options, this.#fetchDefaults(options.queryKey), this.#queryCache), options.revalidateIfStale === true, options.pages);
  }
  #fetchDefaults(queryKey: QueryKey): QueryDefaults {
    const defaults = this.getQueryDefaults(queryKey);
    return defaults === NO_DEFAULTS ? FETCH_DEFAULTS : mergeDefaults(FETCH_DEFAULTS, defaults);
  }
  #fetch<T>(config: ObserverConfig<T, T>, pages?: number): Promise<T> {
    const query = this.#queryCache.build<T>(this, config), data = query.state.data;
    const staleTime = typeof config.staleTime === "function" ? config.staleTime(query) : config.staleTime;
    return data === undefined || query.isStaleByTime(staleTime) ? query.fetch(config, { pages }) : Promise.resolve(data);
  }
  #ensure<T>(config: ObserverConfig<T, T>, revalidate: boolean, pages?: number): Promise<T> {
    const data = this.#queryCache.build<T>(this, config).state.data;
    if (data === undefined) return this.#fetch(config, pages);
    if (revalidate) this.#fetch(config, pages).catch(ignore);
    return Promise.resolve(data);
  }

  removeQueries(filters?: QueryFilters): void {
    notifyManager.batch(() => {
      for (const query of this.#queryCache.findAll(filters)) this.#queryCache.remove(query);
    });
  }
  /** Back to the initial state; who is being shown asks again. */
  resetQueries(filters?: QueryFilters, options?: RefetchOptions): Promise<void> {
    return notifyManager.batch(() => {
      const found = this.#queryCache.findAll(filters), wanted = new Set<AnyQuery>(found);
      for (const query of found) query.reset();
      return this.refetchQueries({ type: "active", predicate: (query) => wanted.has(query) }, options);
    });
  }
  cancelQueries(filters?: QueryFilters, options?: CancelOptions): Promise<void> {
    const how: CancelOptions = { revert: options?.revert ?? true, silent: options?.silent };
    const all = notifyManager.batch(() => this.#queryCache.findAll(filters).map((query) => query.cancel(how)));
    return Promise.all(all).then(ignore);
  }
  /** Says that what there is is old: who is being shown asks again now, the others when they are. */
  invalidateQueries(filters: InvalidateQueryFilters = {}, options?: RefetchOptions): Promise<void> {
    return notifyManager.batch(() => {
      for (const query of this.#queryCache.findAll(filters)) query.invalidate();
      const type = filters.refetchType ?? filters.type ?? "active";
      return type === "none" ? Promise.resolve() : this.refetchQueries({ ...filters, type }, options);
    });
  }
  refetchQueries(filters?: QueryFilters, options?: RefetchOptions): Promise<void> {
    const throwOnError = options?.throwOnError === true, cancelRefetch = options?.cancelRefetch ?? true;
    const all = notifyManager.batch(() =>
      this.#queryCache.findAll(filters).filter((query) => !query.isDisabled() && !query.isStatic()).map((query) => {
        const request = query.refetch({ cancelRefetch, throwOnError });
        const answer = throwOnError ? request : request.catch(ignore);
        // A paused request ends who knows when.
        return query.state.fetchStatus === "paused" ? Promise.resolve() : answer;
      }));
    return Promise.all(all).then(ignore);
  }
  resumePausedMutations(): Promise<void> {
    return onlineManager.isOnline() ? this.#mutationCache.resumePausedMutations() : Promise.resolve();
  }

  getQueryCache(): QueryCache {
    return this.#queryCache;
  }
  getMutationCache(): MutationCache {
    return this.#mutationCache;
  }
  getDefaultOptions(): DefaultOptions {
    return this.#defaults;
  }
  setDefaultOptions(options: DefaultOptions): void {
    this.#defaults = options;
  }
  /** Defaults for every key that begins with this one; a later call wins over an earlier one. */
  setQueryDefaults(queryKey: QueryKey, defaults: QueryDefaults): void {
    this.#queryDefaults.set(hashKey(queryKey), { key: queryKey, defaults });
  }
  /** All the defaults that a key gets. */
  getQueryDefaults(queryKey: QueryKey): QueryDefaults {
    let found = this.#defaults.queries ?? NO_DEFAULTS;
    if (this.#queryDefaults.size === 0) return found;
    for (const { key, defaults } of this.#queryDefaults.values()) if (partialMatchKey(queryKey, key)) found = mergeDefaults(found, defaults);
    return found;
  }
  setMutationDefaults(mutationKey: MutationKey, defaults: MutationDefaults): void {
    this.#mutationDefaults.set(hashKey(mutationKey), { key: mutationKey, defaults });
  }
  getMutationDefaults(mutationKey: MutationKey | undefined): MutationDefaults {
    let found = this.#defaults.mutations ?? {};
    if (mutationKey === undefined) return found;
    for (const { key, defaults } of this.#mutationDefaults.values()) if (partialMatchKey(mutationKey, key)) found = { ...found, ...defaults };
    return found;
  }
  clear(): void {
    this.#queryCache.clear();
    this.#mutationCache.clear();
  }
}
