import type { QueryClient } from "./client.ts";
import { configOf, type ObserverConfig, type RunSource } from "./config.ts";
import type { QueryKey } from "./key.ts";
import type { QueryCache } from "./query-cache.ts";
import { BaseQueryObserver } from "./observer.ts";
import { QueryContext, type LazySignal, type QueryRun } from "./query.ts";
import { infiniteViewOf, type InfiniteQueryObserverResult, type ReadListener, type ResultState } from "./result.ts";
import { skipToken, type FetchDirection, type FetchInfiniteQueryOptions, type InfiniteData, type InfiniteQueryFunctionContext, type InfiniteQueryObserverOptions, type InfiniteSource, type PagesOptions, type QueryDefaults, type QueryMeta, type RefetchOptions } from "./types.ts";

class PageContext<K extends QueryKey, P> extends QueryContext<K> implements InfiniteQueryFunctionContext<K, P> {
  readonly pageParam: P;
  readonly direction: FetchDirection;
  constructor(client: QueryClient, queryKey: K, meta: QueryMeta | undefined, signal: LazySignal, pageParam: P, direction: FetchDirection) {
    super(client, queryKey, meta, signal);
    this.pageParam = pageParam;
    this.direction = direction;
  }
}

function nextParam<TPage, P>(options: PagesOptions<TPage, P>, { pages, pageParams }: InfiniteData<TPage, P>): P | undefined | null {
  const last = pages.length - 1;
  return last < 0 ? undefined : options.getNextPageParam(pages[last]!, pages, pageParams[last]!, pageParams);
}
function previousParam<TPage, P>(options: PagesOptions<TPage, P>, { pages, pageParams }: InfiniteData<TPage, P>): P | undefined | null {
  return pages.length === 0 ? undefined : options.getPreviousPageParam?.(pages[0]!, pages, pageParams[0]!, pageParams);
}
/** The list with one more item at an end; past the limit, the item of the other end leaves. */
function withOne<TItem>(list: TItem[], item: TItem, atStart: boolean, max: number | undefined): TItem[] {
  const next = atStart ? [item, ...list] : [...list, item];
  if (max === undefined || max <= 0 || next.length <= max) return next;
  return atStart ? next.slice(0, -1) : next.slice(1);
}

function pagesRun<TPage, P, K extends QueryKey>(options: InfiniteSource<TPage, P, K>, meta: QueryMeta | undefined): RunSource<InfiniteData<TPage, P>> {
  const { queryFn, queryKey, maxPages } = options;
  const pagesOf = (data: InfiniteData<TPage, P> | undefined) => ({
    next: data !== undefined && (nextParam(options, data) ?? undefined) !== undefined,
    previous: data !== undefined && (previousParam(options, data) ?? undefined) !== undefined,
  });
  if (queryFn === undefined || queryFn === skipToken) return { run: undefined, isSkipped: queryFn === skipToken, pagesOf };
  const run = async (from: QueryRun<InfiniteData<TPage, P>>): Promise<InfiniteData<TPage, P>> => {
    const add = async (data: InfiniteData<TPage, P>, param: P, atStart: boolean): Promise<InfiniteData<TPage, P>> => {
      // Who read the signal of a page asked to stop between pages too.
      if (from.signal.wasRead) from.signal.read().throwIfAborted();
      const page = await queryFn(new PageContext<K, P>(from.client, queryKey, meta, from.signal, param, atStart ? "backward" : "forward"));
      return { pages: withOne(data.pages, page, atStart, maxPages), pageParams: withOne(data.pageParams, param, atStart, maxPages) };
    };
    const known = from.data, direction = from.fetchOptions?.direction;
    if (direction !== undefined && known !== undefined && known.pages.length > 0) {
      const param = direction === "backward" ? previousParam(options, known) : nextParam(options, known);
      return param === undefined || param === null ? known : add(known, param, direction === "backward");
    }
    // All the pages there are, one after another: the answer of each says where the next begins.
    const count = from.fetchOptions?.pages ?? known?.pages.length ?? 0;
    const empty: InfiniteData<TPage, P> = { pages: [], pageParams: [] };
    const first = known !== undefined && known.pageParams.length > 0 ? known.pageParams[0]! : options.initialPageParam;
    let data = await add(empty, first, false);
    for (let page = 1; page < count; page++) {
      const param = nextParam(options, data);
      if (param === undefined || param === null) break;
      data = await add(data, param, false);
    }
    return data;
  };
  return { run, isSkipped: false, pagesOf };
}
export function infiniteConfig<TPage, P, S, K extends QueryKey>(options: InfiniteQueryObserverOptions<TPage, Error, S, K, P>, defaults: QueryDefaults, cache: QueryCache): ObserverConfig<InfiniteData<TPage, P>, S> {
  return configOf<InfiniteData<TPage, P>, S>(options, pagesRun<TPage, P, K>(options, options.meta ?? defaults.meta), defaults, cache);
}
export function infiniteFetchConfig<TPage, P, K extends QueryKey>(options: FetchInfiniteQueryOptions<TPage, Error, K, P>, defaults: QueryDefaults, cache: QueryCache): ObserverConfig<InfiniteData<TPage, P>, InfiniteData<TPage, P>> {
  return configOf<InfiniteData<TPage, P>, InfiniteData<TPage, P>>(options, pagesRun<TPage, P, K>(options, options.meta ?? defaults.meta), defaults, cache);
}

export class InfiniteQueryObserver<TPage, E = Error, S = InfiniteData<TPage>, K extends QueryKey = QueryKey, P = unknown> extends BaseQueryObserver<InfiniteData<TPage, P>, S, InfiniteQueryObserverResult<S>> {
  readonly refetch = (options?: RefetchOptions): Promise<InfiniteQueryObserverResult<S>> => this.fetchResult(options);
  readonly fetchNextPage = (options?: RefetchOptions): Promise<InfiniteQueryObserverResult<S>> => this.fetchResult({ ...options, direction: "forward" });
  readonly fetchPreviousPage = (options?: RefetchOptions): Promise<InfiniteQueryObserverResult<S>> => this.fetchResult({ ...options, direction: "backward" });
  constructor(client: QueryClient, options: InfiniteQueryObserverOptions<TPage, Error, S, K, P>) {
    super(client, infiniteConfig(options, client.getQueryDefaults(options.queryKey), client.getQueryCache()));
  }
  /** These options with the defaults of the client. */
  configOf<N extends QueryKey>(options: InfiniteQueryObserverOptions<TPage, Error, S, N, P>): ObserverConfig<InfiniteData<TPage, P>, S> {
    return infiniteConfig(options, this.client.getQueryDefaults(options.queryKey), this.client.getQueryCache());
  }
  setOptions<N extends QueryKey>(options: InfiniteQueryObserverOptions<TPage, Error, S, N, P>): void {
    this.applyConfig(this.configOf(options));
  }
  protected viewOf(state: ResultState<S>, onRead?: ReadListener): InfiniteQueryObserverResult<S> {
    return infiniteViewOf<S>(state, this, onRead);
  }
}
