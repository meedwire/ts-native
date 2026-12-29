import type { QueryClient } from "./client.ts";
import { matchRest } from "./filters.ts";
import { KeyMap, KeyStart, type QueryKey } from "./key.ts";
import { notifyManager } from "./notify.ts";
import { Query, type AnyQuery, type QueryAction, type QueryConfig, type QueryState } from "./query.ts";
import { Subscribable } from "./subscribable.ts";
import type { QueryFilters } from "./types.ts";

export type QueryCacheNotifyEvent =
  | { readonly type: "updated"; readonly query: AnyQuery; readonly action: QueryAction }
  | { readonly type: "added" | "removed" | "observerAdded" | "observerRemoved" | "observerResultsUpdated" | "observerOptionsUpdated"; readonly query: AnyQuery };
/** Called once per request, whoever asked for it. */
export interface QueryCacheConfig {
  readonly onSuccess?: (data: unknown, query: AnyQuery) => void;
  readonly onError?: (error: Error, query: AnyQuery) => void;
  readonly onSettled?: (data: unknown, error: Error | null, query: AnyQuery) => void;
}

/**
 * A query of the cache as a query of `T`. This is the only place that takes a type on trust: the cache holds queries of every type, and nothing at run time
 * says which one this is. It is right as long as each key always has the same type of data (KNOWN_ISSUES §620). Not part of the public API.
 */
export function trustedQuery<T>(query: AnyQuery | undefined): Query<T> | undefined;
export function trustedQuery(query: AnyQuery | undefined): AnyQuery | undefined {
  return query;
}

export class QueryCache extends Subscribable<(event: QueryCacheNotifyEvent) => void> {
  readonly config: QueryCacheConfig;
  readonly #queries = new KeyMap<AnyQuery>();
  constructor(config: QueryCacheConfig = {}) {
    super();
    this.config = config;
  }

  /** The query of these options, made now if there is none. */
  build<T>(client: QueryClient, options: QueryConfig<T>, state?: QueryState<T>): Query<T> {
    const known = trustedQuery<T>(this.#queries.get(options.queryHash));
    if (known !== undefined) return known;
    const query = new Query<T>(client, this, options, state);
    this.#queries.set(query.queryHash, query.queryKey, query);
    this.notify({ type: "added", query });
    return query;
  }
  get(queryHash: string): AnyQuery | undefined {
    return this.#queries.get(queryHash);
  }
  /** The query of a key. */
  of(queryKey: QueryKey): AnyQuery | undefined {
    return this.#queries.find(queryKey);
  }
  /** The text of a key, not made again for one that is here. */
  hashOf(queryKey: QueryKey): string {
    return this.#queries.hashOf(queryKey);
  }
  remove(query: AnyQuery): void {
    const known = this.#queries.get(query.queryHash);
    if (known === undefined) return;
    query.destroy();
    if (known === query) this.#queries.delete(query.queryHash);
    this.notify({ type: "removed", query });
  }
  clear(): void {
    notifyManager.batch(() => {
      for (const query of this.getAll()) this.remove(query);
    });
  }
  getAll(): AnyQuery[] {
    return this.#queries.values();
  }
  /** The first query of these filters; the key is the whole key unless `exact` is `false`. */
  find(filters: QueryFilters): AnyQuery | undefined {
    if (filters.exact !== false && filters.queryKey !== undefined) return this.#findExact(filters.queryKey, filters);
    const start = filters.queryKey === undefined ? undefined : new KeyStart(filters.queryKey);
    return this.#queries.first((query, entry) => (start === undefined || start.isOf(entry)) && matchRest(filters, query));
  }
  findAll(filters: QueryFilters = {}): AnyQuery[] {
    if (filters.exact === true && filters.queryKey !== undefined) {
      const query = this.#findExact(filters.queryKey, filters);
      return query === undefined ? [] : [query];
    }
    const found: AnyQuery[] = [];
    // Nobody looks at it: it is not active, whatever its key says.
    const active = filters.type === "active", start = filters.queryKey === undefined ? undefined : new KeyStart(filters.queryKey);
    this.#queries.forEach((query, entry) => {
      if (!(active && query.getObserversCount() === 0) && (start === undefined || start.isOf(entry)) && matchRest(filters, query)) found.push(query);
    });
    return found;
  }
  /** A whole key has one query at most: the others are not looked at. */
  #findExact(queryKey: QueryKey, filters: QueryFilters): AnyQuery | undefined {
    const query = this.of(queryKey);
    return query !== undefined && matchRest(filters, query) ? query : undefined;
  }
  notify(event: QueryCacheNotifyEvent): void {
    if (this.hasListeners()) this.#tell(event);
  }
  // Apart from the test: a function that makes another one pays for it as soon as it is called.
  #tell(event: QueryCacheNotifyEvent): void {
    notifyManager.batch(() => this.listeners.forEach((listener) => listener(event)));
  }
  onFocus(): void {
    notifyManager.batch(() => {
      for (const query of this.getAll()) query.onFocus();
    });
  }
  onOnline(): void {
    notifyManager.batch(() => {
      for (const query of this.getAll()) query.onOnline();
    });
  }
}
