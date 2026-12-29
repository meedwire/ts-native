import { Set } from "native:set";
import type { QueryClient } from "./client.ts";
import { queryConfig, type ObserverConfig } from "./config.ts";
import { focusManager } from "./environment.ts";
import type { QueryKey } from "./key.ts";
import { notifyManager } from "./notify.ts";
import { fetchingState, type Query, type QueryState, type QueryWatcher } from "./query.ts";
import { ResultView, sameResult, valueOf, viewOf, type QueryObserverResult, type ReadListener, type ResultState } from "./result.ts";
import { ignore, toError } from "./retryer.ts";
import { replaceEqualDeep } from "./share.ts";
import { Subscribable } from "./subscribable.ts";
import { isValidTimeout, timeoutManager, type Timer } from "./timers.ts";
import type { FetchOptions, QueryObserverOptions, QueryResultKey, RefetchOn, RefetchOptions, StaleTime } from "./types.ts";

function isEnabled<T, S>(config: ObserverConfig<T, S>, query: Query<T>): boolean {
  return typeof config.enabled === "function" ? config.enabled(query) : config.enabled;
}
function staleTimeOf<T, S>(config: ObserverConfig<T, S>, query: Query<T>): StaleTime {
  return typeof config.staleTime === "function" ? config.staleTime(query) : config.staleTime;
}
function isStale<T, S>(config: ObserverConfig<T, S>, query: Query<T>): boolean {
  return isEnabled(config, query) && query.isStaleByTime(staleTimeOf(config, query));
}
function shouldFetchOn<T, S>(config: ObserverConfig<T, S>, query: Query<T>, when: RefetchOn | ((query: Query<T>) => RefetchOn)): boolean {
  if (!isEnabled(config, query) || staleTimeOf(config, query) === "static") return false;
  const answer = typeof when === "function" ? when(query) : when;
  return answer === "always" || (answer && isStale(config, query));
}
function shouldFetchOnMount<T, S>(config: ObserverConfig<T, S>, query: Query<T>): boolean {
  if (query.state.data !== undefined) return shouldFetchOn(config, query, config.refetchOnMount);
  return isEnabled(config, query) && (query.state.status !== "error" || config.retryOnMount);
}
/** Whether new options ask for a request: another query, or the same one that was off. */
function shouldFetchOnChange<T, S>(config: ObserverConfig<T, S>, query: Query<T>, before: ObserverConfig<T, S>, queryBefore: Query<T>): boolean {
  return (query !== queryBefore || !isEnabled(before, query)) && isStale(config, query);
}
function isPlaceholderMaker<T>(value: T | ((previous: T | undefined, query: Query<T> | undefined) => T | undefined)): value is (previous: T | undefined, query: Query<T> | undefined) => T | undefined {
  return typeof value === "function";
}
/** Without a `select`, what is shown is the data of the query: `S` is `T`. */
function unselected<T, S>(data: T): S;
function unselected(data: unknown): unknown {
  return data;
}

/** What `useQuery` and `useInfiniteQuery` have in common: one observer, one query at a time, and the result of it. `R` is the kind of result. */
export abstract class BaseQueryObserver<T, S, R extends ResultView<S>> extends Subscribable<(result: R) => void> implements QueryWatcher<T> {
  options: ObserverConfig<T, S>;
  protected readonly client: QueryClient;
  #query: Query<T>;
  #stateAtStart: QueryState<T>;
  #result: ResultState<S>;
  #resultView: R | undefined = undefined;
  #resultFrom: QueryState<T>;
  #resultOptions: ObserverConfig<T, S>;
  #lastWithData: Query<T> | undefined = undefined;
  #selectFn: ((data: T) => S) | undefined = undefined;
  #selected: S | undefined = undefined;
  #selectError: Error | null = null;
  #staleTimer: Timer | undefined = undefined;
  #intervalTimer: Timer | undefined = undefined;
  #interval: number | false = false;
  /** What was read of a result that is tracked. */
  #tracked: Set<QueryResultKey> | undefined = undefined;

  constructor(client: QueryClient, config: ObserverConfig<T, S>) {
    super();
    this.client = client;
    this.options = config;
    this.#query = client.getQueryCache().build(client, config);
    this.#query.setOptions(config);
    this.#stateAtStart = this.#query.state;
    this.#resultFrom = this.#query.state;
    this.#resultOptions = config;
    this.#result = this.#createResult(undefined, this.#query, config, false);
    if (this.#query.state.data !== undefined) this.#lastWithData = this.#query;
    client.getQueryCache().notify({ type: "observerResultsUpdated", query: this.#query });
  }
  protected abstract viewOf(state: ResultState<S>, onRead?: ReadListener): R;

  protected override onSubscribe(): void {
    if (this.listeners.size !== 1) return;
    this.#query.addObserver(this);
    if (shouldFetchOnMount(this.options, this.#query)) this.#execute();
    else this.updateResult();
    this.#updateTimers();
  }
  protected override onUnsubscribe(): void {
    if (!this.hasListeners()) this.destroy();
  }
  destroy(): void {
    this.forgetListeners();
    this.#clearTimers();
    this.#query.removeObserver(this);
  }

  isEnabled(): boolean {
    return isEnabled(this.options, this.#query);
  }
  isStatic(): boolean {
    return staleTimeOf(this.options, this.#query) === "static";
  }
  isStale(): boolean {
    return this.#result.isStale;
  }
  shouldFetchOnWindowFocus(): boolean {
    return shouldFetchOn(this.options, this.#query, this.options.refetchOnWindowFocus);
  }
  shouldFetchOnReconnect(): boolean {
    return shouldFetchOn(this.options, this.#query, this.options.refetchOnReconnect);
  }
  refetchOnEvent(): void {
    this.fetchResult({ cancelRefetch: false });
  }
  getCurrentQuery(): Query<T> {
    return this.#query;
  }

  applyConfig(config: ObserverConfig<T, S>): void {
    const before = this.options, queryBefore = this.#query;
    this.options = config;
    this.#updateQuery();
    const query = this.#query;
    query.setOptions(config);
    if (before !== config) this.client.getQueryCache().notify({ type: "observerOptionsUpdated", query });
    const mounted = this.hasListeners();
    if (mounted && shouldFetchOnChange(config, query, before, queryBefore)) this.#execute();
    this.updateResult();
    if (!mounted) return;
    const moved = query !== queryBefore || isEnabled(config, query) !== isEnabled(before, query);
    if (moved || staleTimeOf(config, query) !== staleTimeOf(before, query)) this.#updateStaleTimer();
    const interval = this.#nextInterval();
    if (moved || interval !== this.#interval) this.#updateInterval(interval);
  }

  getCurrentResult(): R {
    this.#resultView ??= this.viewOf(this.#result);
    return this.#resultView;
  }
  /** The result these options are about to have: what a component shows before it is mounted. `asks`: with the request that they will make already in it. */
  getOptimisticResult(config: ObserverConfig<T, S>, asks = true): R {
    const query = this.client.getQueryCache().build(this.client, config);
    const result = this.#createResult(this.#result, query, config, asks);
    if (sameResult(this.#result, result)) return this.getCurrentResult();
    this.#result = result;
    this.#resultView = this.viewOf(result);
    this.#resultOptions = this.options;
    this.#resultFrom = this.#query.state;
    return this.#resultView;
  }
  /** The same result, taking note of what is read from it: from then on only a change in one of those is told. */
  trackResult(result: R, onPropTracked?: ReadListener): R {
    return this.viewOf(ResultView.stateOf(result), (key) => {
      this.trackProp(key);
      onPropTracked?.(key);
    });
  }
  trackProp(key: QueryResultKey): void {
    this.#tracked ??= new Set<QueryResultKey>();
    this.#tracked.add(key);
  }

  protected fetchResult(options?: FetchOptions): Promise<R> {
    const { throwOnError, direction } = options ?? {};
    return this.#execute({ throwOnError, direction, cancelRefetch: options?.cancelRefetch ?? true }).then(() => {
      this.updateResult();
      return this.getCurrentResult();
    });
  }
  async #execute(options?: FetchOptions): Promise<void> {
    this.#updateQuery();
    const request = this.#query.fetch(this.options, options);
    if (options?.throwOnError === true) await request;
    else await request.then(ignore, ignore);
  }

  updateResult(): void {
    const before = this.#result, next = this.#createResult(before, this.#query, this.options, false);
    this.#resultFrom = this.#query.state;
    this.#resultOptions = this.options;
    if (this.#resultFrom.data !== undefined) this.#lastWithData = this.#query;
    if (sameResult(next, before)) return;
    this.#result = next;
    this.#resultView = undefined;
    this.#tell(this.#isWorthTelling(before, next));
  }
  #tell(isWorth: boolean): void {
    notifyManager.batch(() => {
      if (isWorth && this.hasListeners()) {
        const result = this.getCurrentResult();
        this.listeners.forEach((listener) => listener(result));
      }
      this.client.getQueryCache().notify({ type: "observerResultsUpdated", query: this.#query });
    });
  }
  onQueryUpdate(): void {
    this.updateResult();
    if (this.hasListeners()) this.#updateTimers();
  }
  #isWorthTelling(before: ResultState<S>, next: ResultState<S>): boolean {
    const given = this.options.notifyOnChangeProps, wanted = typeof given === "function" ? given() : given;
    if (wanted === "all") return true;
    const keys = wanted ?? this.#tracked;
    if (keys === undefined) return true;
    for (const key of keys) if (valueOf(before, key) !== valueOf(next, key)) return true;
    return false;
  }

  #updateQuery(): void {
    const query = this.client.getQueryCache().build(this.client, this.options), before = this.#query;
    if (query === before) return;
    this.#query = query;
    this.#stateAtStart = query.state;
    if (this.hasListeners()) {
      before.removeObserver(this);
      query.addObserver(this);
    }
  }

  #createResult(before: ResultState<S> | undefined, query: Query<T>, config: ObserverConfig<T, S>, optimistic: boolean): ResultState<S> {
    const start = query === this.#query ? this.#stateAtStart : query.state;
    let state = query.state;
    if (optimistic) {
      const starts = this.hasListeners() ? shouldFetchOnChange(config, query, this.options, this.#query) : shouldFetchOnMount(config, query);
      if (starts) state = fetchingState(state, query.options.networkMode);
    }
    let { error, errorUpdatedAt, status } = state;
    let source = state.data, data: S | undefined = undefined, isPlaceholderData = false, isSelected = false;
    const given = config.placeholderData;
    if (given !== undefined && source === undefined && status === "pending") {
      if (before?.isPlaceholderData === true && given === this.#resultOptions.placeholderData) {
        data = before.data;
        isSelected = true;
      } else source = isPlaceholderMaker(given) ? given(this.#lastWithData?.state.data, this.#lastWithData) : given;
      if (data !== undefined || source !== undefined) {
        status = "success";
        isPlaceholderData = true;
      }
    }
    if (!isSelected && source !== undefined) {
      if (config.select === undefined) data = isPlaceholderData ? this.#share(before?.data, unselected<T, S>(source), config) : unselected<T, S>(source);
      else if (before !== undefined && state.data === this.#resultFrom.data && !isPlaceholderData && config.select === this.#selectFn) data = this.#selected;
      else {
        try {
          this.#selectFn = config.select;
          data = this.#share(before?.data, config.select(source), config);
          this.#selected = data;
          this.#selectError = null;
        } catch (thrown) {
          this.#selectError = toError(thrown);
        }
      }
    } else if (data === undefined) this.#selectError = null;
    if (this.#selectError !== null) {
      error = this.#selectError;
      data = this.#selected;
      errorUpdatedAt = timeoutManager.now();
      status = "error";
      isPlaceholderData = false;
    }
    const pages = config.pagesOf?.(state.data);
    return {
      status,
      fetchStatus: state.fetchStatus,
      data,
      dataUpdatedAt: state.dataUpdatedAt,
      error,
      errorUpdatedAt,
      errorUpdateCount: state.errorUpdateCount,
      failureCount: state.fetchFailureCount,
      failureReason: state.fetchFailureReason,
      isFetched: query.isFetched(),
      isFetchedAfterMount: state.dataUpdateCount > start.dataUpdateCount || state.errorUpdateCount > start.errorUpdateCount,
      isPlaceholderData,
      isStale: isStale(config, query),
      isEnabled: isEnabled(config, query),
      direction: state.fetchDirection,
      hasNextPage: pages?.next ?? false,
      hasPreviousPage: pages?.previous ?? false,
    };
  }
  #share(before: S | undefined, next: S, config: ObserverConfig<T, S>): S {
    return before === undefined || config.structuralSharing === false ? next : replaceEqualDeep<S>(before, next);
  }

  #updateTimers(): void {
    this.#updateStaleTimer();
    this.#updateInterval(this.#nextInterval());
  }
  #clearTimers(): void {
    this.#staleTimer?.cancel();
    this.#staleTimer = undefined;
    this.#intervalTimer?.cancel();
    this.#intervalTimer = undefined;
  }
  /** Data that will get old while it is shown says so by itself. */
  #updateStaleTimer(): void {
    this.#staleTimer?.cancel();
    this.#staleTimer = undefined;
    const staleTime = staleTimeOf(this.options, this.#query);
    if (this.#result.isStale || staleTime === "static" || !isValidTimeout(staleTime) || !this.isEnabled()) return;
    // One more millisecond, for the timer that comes a little early.
    const left = Math.max(this.#result.dataUpdatedAt + staleTime - timeoutManager.now(), 0) + 1;
    this.#staleTimer = timeoutManager.after(() => {
      if (!this.#result.isStale) this.updateResult();
    }, left);
  }
  #nextInterval(): number | false {
    const given = this.options.refetchInterval;
    return (typeof given === "function" ? given(this.#query) : given) ?? false;
  }
  #updateInterval(interval: number | false): void {
    this.#intervalTimer?.cancel();
    this.#intervalTimer = undefined;
    this.#interval = interval;
    if (interval === false || interval === 0 || !isValidTimeout(interval) || !this.isEnabled()) return;
    this.#intervalTimer = timeoutManager.every(() => {
      if (this.options.refetchIntervalInBackground || focusManager.isFocused()) this.#execute();
    }, interval);
  }
}

export class QueryObserver<T, E = Error, S = T, K extends QueryKey = QueryKey> extends BaseQueryObserver<T, S, QueryObserverResult<S>> {
  readonly refetch = (options?: RefetchOptions): Promise<QueryObserverResult<S>> => this.fetchResult(options);
  constructor(client: QueryClient, options: QueryObserverOptions<T, Error, S, K>) {
    super(client, queryConfig(options, client.getQueryDefaults(options.queryKey), client.getQueryCache()));
  }
  /** These options with the defaults of the client. */
  configOf<N extends QueryKey>(options: QueryObserverOptions<T, Error, S, N>): ObserverConfig<T, S> {
    return queryConfig(options, this.client.getQueryDefaults(options.queryKey), this.client.getQueryCache());
  }
  setOptions<N extends QueryKey>(options: QueryObserverOptions<T, Error, S, N>): void {
    this.applyConfig(this.configOf(options));
  }
  protected viewOf(state: ResultState<S>, onRead?: ReadListener): QueryObserverResult<S> {
    return viewOf<S>(state, this, onRead);
  }
}
