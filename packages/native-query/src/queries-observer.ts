import { Map } from "native:map";
import { Set } from "native:set";
import type { QueryClient } from "./client.ts";
import { queryConfig, type ObserverConfig } from "./config.ts";
import type { QueryKey } from "./key.ts";
import { notifyManager } from "./notify.ts";
import { QueryObserver } from "./observer.ts";
import type { AnyQuery } from "./query.ts";
import type { QueryObserverResult } from "./result.ts";
import { replaceEqualDeep } from "./share.ts";
import { Subscribable } from "./subscribable.ts";
import type { QueryObserverOptions, QueryResultKey, SkipToken } from "./types.ts";

/** Options of any type, for a list where each query has its own. */
export interface AnyQueryOptions {
  readonly queryKey: QueryKey;
  readonly queryFn?: ((context: never) => unknown) | SkipToken;
  readonly select?: (data: never) => unknown;
}
type FetchedBy<O> = O extends { readonly queryFn?: infer F } ? (Exclude<F, SkipToken | undefined> extends (context: never) => infer R ? Awaited<R> : unknown) : unknown;
type ShownBy<O> = O extends { readonly select?: infer F } ? (Exclude<F, undefined> extends (data: never) => infer S ? (unknown extends S ? FetchedBy<O> : S) : FetchedBy<O>) : FetchedBy<O>;
/** The options of each query, checked against what its own `queryFn` gives. */
export type CheckedQueries<Q extends readonly AnyQueryOptions[]> = { readonly [I in keyof Q]: Q[I] & QueryObserverOptions<FetchedBy<Q[I]>, Error, ShownBy<Q[I]>, Q[I]["queryKey"]> };
/** The result of each query, in the same order. */
export type QueriesResults<Q extends readonly AnyQueryOptions[]> = { -readonly [I in keyof Q]: QueryObserverResult<ShownBy<Q[I]>> };
export interface QueriesObserverOptions<Q extends readonly AnyQueryOptions[], C> {
  /** Makes a single value of all the results. Runs again only when one of them, or the function itself, changes. */
  readonly combine?: (results: QueriesResults<Q>) => C;
}

type Observer = QueryObserver<unknown, Error, unknown>;
type Results = QueryObserverResult<unknown>[];
interface Match {
  readonly observer: Observer;
  readonly config: ObserverConfig<unknown, unknown>;
}
/** The list keeps queries of several types together. Each observer gives to a `select` only what came from the `queryFn` beside it, so none sees the type of another. */
function openOptions(options: AnyQueryOptions): QueryObserverOptions<unknown, Error, unknown>;
function openOptions(options: AnyQueryOptions): AnyQueryOptions {
  return options;
}
/** And the results are given back in the order of the queries, each with its type. */
function closeResults<R>(results: Results): R;
function closeResults(results: Results): unknown {
  return results;
}

/** Follows a list of queries, which may grow, shrink and change order. */
export class QueriesObserver<const Q extends readonly AnyQueryOptions[], C = QueriesResults<Q>> extends Subscribable<(results: QueriesResults<Q>) => void> {
  readonly #client: QueryClient;
  #combine: ((results: QueriesResults<Q>) => C) | undefined;
  #matches: Match[] = [];
  #results: Results = [];
  #combined: C | undefined = undefined;
  #combinedWith: ((results: QueriesResults<Q>) => C) | undefined = undefined;
  #combinedFrom: Results | undefined = undefined;
  #combinedHashes = "";

  constructor(client: QueryClient, queries: CheckedQueries<Q>, options?: QueriesObserverOptions<Q, C>) {
    super();
    this.#client = client;
    this.#combine = options?.combine;
    this.setQueries(queries, options);
  }
  protected override onSubscribe(): void {
    if (this.listeners.size === 1) for (const { observer } of this.#matches) this.#follow(observer);
  }
  protected override onUnsubscribe(): void {
    if (!this.hasListeners()) this.destroy();
  }
  destroy(): void {
    this.forgetListeners();
    for (const { observer } of this.#matches) observer.destroy();
  }

  setQueries(queries: CheckedQueries<Q>, options?: QueriesObserverOptions<Q, C>): void {
    this.#combine = options?.combine;
    notifyManager.batch(() => {
      const before = this.#matches, now = this.#match(queries);
      for (const { observer, config } of now) observer.applyConfig(config);
      const results: Results = now.map(({ observer }) => observer.getCurrentResult());
      const moved = before.length !== now.length || now.some(({ observer }, index) => observer !== before[index]!.observer);
      if (!moved && !results.some((result, index) => result !== this.#results[index])) return;
      this.#matches = now;
      this.#results = results;
      if (!this.hasListeners()) return;
      if (moved) {
        const had = new Set<Observer>(before.map(({ observer }) => observer)), has = new Set<Observer>(now.map(({ observer }) => observer));
        for (const { observer } of before) if (!has.has(observer)) observer.destroy();
        for (const { observer } of now) if (!had.has(observer)) this.#follow(observer);
      }
      this.#tell();
    });
  }
  getCurrentResult(): QueriesResults<Q> {
    return closeResults<QueriesResults<Q>>(this.#results);
  }
  getQueries(): AnyQuery[] {
    return this.#matches.map(({ observer }) => observer.getCurrentQuery());
  }
  /** What a component shows before it is mounted: the results, how to combine them, and the results that take note of what is read. */
  getOptimisticResult(queries: CheckedQueries<Q>, combine?: (results: QueriesResults<Q>) => C, asks = true): {
    readonly results: QueriesResults<Q>;
    readonly combined: (results?: QueriesResults<Q>) => C | undefined;
    readonly tracked: () => QueriesResults<Q>;
  } {
    const matches = this.#match(queries), results: Results = matches.map(({ observer, config }) => observer.getOptimisticResult(config, asks));
    // Who starts to listen has seen these.
    if (!this.hasListeners() && results.length === this.#matches.length && matches.every(({ observer }, index) => observer === this.#matches[index]!.observer)) this.#results = results;
    const hashes = matches.map(({ config }) => config.queryHash).join("\n"), typed = closeResults<QueriesResults<Q>>(results);
    return {
      results: typed,
      combined: (given) => (combine === undefined ? undefined : this.#combineResults(given ?? typed, combine, hashes)),
      tracked: () => closeResults<QueriesResults<Q>>(this.#track(results, matches)),
    };
  }

  #follow(observer: Observer): void {
    observer.subscribe((result) => {
      const index = this.#matches.findIndex((match) => match.observer === observer);
      if (index < 0) return;
      this.#results = this.#results.slice();
      this.#results[index] = result;
      this.#tell();
    });
  }
  /** The observers there are, for the queries that go on; new ones for the rest. */
  #match(queries: readonly AnyQueryOptions[]): Match[] {
    const free = new Map<string, Observer[]>();
    for (const { observer } of this.#matches) {
      const same = free.get(observer.options.queryHash);
      if (same === undefined) free.set(observer.options.queryHash, [observer]);
      else same.push(observer);
    }
    return queries.map((given) => {
      const options = openOptions(given), config = queryConfig(options, this.#client.getQueryDefaults(options.queryKey), this.#client.getQueryCache());
      return { observer: free.get(config.queryHash)?.shift() ?? new QueryObserver<unknown, Error, unknown>(this.#client, options), config };
    });
  }
  /** What is read from one result is watched in all of them. */
  #track(results: Results, matches: Match[]): Results {
    const seen = new Set<QueryResultKey>();
    return matches.map(({ observer, config }, index) => {
      if (config.notifyOnChangeProps !== undefined) return results[index]!;
      return observer.trackResult(results[index]!, (key) => {
        if (seen.has(key)) return;
        seen.add(key);
        for (const match of matches) match.observer.trackProp(key);
      });
    });
  }
  #combineResults(results: QueriesResults<Q>, combine: (results: QueriesResults<Q>) => C, hashes: string | undefined): C {
    const known = this.#combined;
    if (known !== undefined && this.#results === this.#combinedFrom && combine === this.#combinedWith && (hashes === undefined || hashes === this.#combinedHashes)) return known;
    this.#combinedWith = combine;
    this.#combinedFrom = this.#results;
    if (hashes !== undefined) this.#combinedHashes = hashes;
    const next = combine(results), kept = known === undefined ? next : replaceEqualDeep<C>(known, next);
    this.#combined = kept;
    return kept;
  }
  #tell(): void {
    if (!this.hasListeners()) return;
    const combine = this.#combine;
    if (combine !== undefined) {
      const before = this.#combined;
      if (this.#combineResults(closeResults<QueriesResults<Q>>(this.#track(this.#results, this.#matches)), combine, undefined) === before) return;
    }
    const results = this.getCurrentResult();
    notifyManager.batch(() => this.listeners.forEach((listener) => listener(results)));
  }
}
