import type { QueryCache } from "./query-cache.ts";
import type { QueryClient } from "./client.ts";
import type { QueryKey } from "./key.ts";
import { Removable } from "./removable.ts";
import { CancelledError, canFetch, ignore, Retryer, toError, type CancelOptions, type NetworkMode, type RetryDelayValue, type RetryValue } from "./retryer.ts";
import { notifyManager } from "./notify.ts";
import { replaceEqualDeep } from "./share.ts";
import { timeoutManager } from "./timers.ts";
import type { FetchDirection, FetchOptions, FetchStatus, QueryFunctionContext, QueryMeta, QueryStatus, StaleTime } from "./types.ts";

export interface QueryState<T> {
  readonly data: T | undefined;
  readonly dataUpdateCount: number;
  readonly dataUpdatedAt: number;
  readonly error: Error | null;
  readonly errorUpdateCount: number;
  readonly errorUpdatedAt: number;
  readonly fetchFailureCount: number;
  readonly fetchFailureReason: Error | null;
  /** Which page an infinite query is asking for; `undefined` when it is all of them. */
  readonly fetchDirection: FetchDirection | undefined;
  readonly isInvalidated: boolean;
  readonly status: QueryStatus;
  readonly fetchStatus: FetchStatus;
}

/** What a request gets from its query. */
export interface QueryRun<T> {
  readonly client: QueryClient;
  readonly data: T | undefined;
  readonly fetchOptions: FetchOptions | undefined;
  readonly signal: LazySignal;
}
/** The options of a query with the defaults already in. */
export interface QueryConfig<T> {
  readonly queryKey: QueryKey;
  readonly queryHash: string;
  /** The `queryFn`, whatever its kind; `undefined` without one. */
  readonly run: ((from: QueryRun<T>) => T | Promise<T>) | undefined;
  readonly isSkipped: boolean;
  readonly gcTime: number | undefined;
  readonly retry: RetryValue | undefined;
  readonly retryDelay: RetryDelayValue | undefined;
  readonly networkMode: NetworkMode | undefined;
  readonly meta: QueryMeta | undefined;
  readonly initialData: T | (() => T | undefined) | undefined;
  readonly initialDataUpdatedAt: number | (() => number | undefined) | undefined;
  readonly structuralSharing: boolean | ((previous: T | undefined, next: T) => T);
}

export type QueryAction =
  | { readonly type: "fetch"; readonly direction: FetchDirection | undefined }
  | { readonly type: "success"; readonly data: unknown; readonly manual: boolean }
  | { readonly type: "error"; readonly error: Error }
  | { readonly type: "failed"; readonly failureCount: number; readonly error: Error }
  | { readonly type: "invalidate" | "pause" | "continue" | "setState" };

/** A query whose type of data is not known: what the filters, the events and the defaults see. */
export interface AnyQuery {
  readonly queryKey: QueryKey;
  readonly queryHash: string;
  readonly state: QueryState<unknown>;
  get meta(): QueryMeta | undefined;
  isActive(): boolean;
  isDisabled(): boolean;
  isFetched(): boolean;
  isStale(): boolean;
  isStatic(): boolean;
  isStaleByTime(staleTime?: StaleTime): boolean;
  getObserversCount(): number;
  invalidate(): void;
  reset(): void;
  cancel(options?: CancelOptions): Promise<void>;
  /** Asks again with what the query already has; the answer is in `state`. */
  refetch(options?: FetchOptions): Promise<void>;
  onFocus(): void;
  onOnline(): void;
  destroy(): void;
}
/** An observer as its query sees it. */
export interface QueryWatcher<T> {
  readonly options: QueryConfig<T>;
  isEnabled(): boolean;
  isStatic(): boolean;
  isStale(): boolean;
  shouldFetchOnWindowFocus(): boolean;
  shouldFetchOnReconnect(): boolean;
  refetchOnEvent(): void;
  onQueryUpdate(): void;
}

/** The signal of a request, and whether the `queryFn` asked for it. */
export class LazySignal {
  #controller: AbortController | undefined = undefined;
  #isAborted = false;
  wasRead = false;
  read(): AbortSignal {
    this.wasRead = true;
    const controller = this.#controller ?? new AbortController();
    this.#controller = controller;
    if (this.#isAborted) controller.abort();
    return controller.signal;
  }
  abort(): void {
    this.#isAborted = true;
    this.#controller?.abort();
  }
}
export class QueryContext<K extends QueryKey> implements QueryFunctionContext<K> {
  readonly client: QueryClient;
  readonly queryKey: K;
  readonly meta: QueryMeta | undefined;
  readonly #signal: LazySignal;
  constructor(client: QueryClient, queryKey: K, meta: QueryMeta | undefined, signal: LazySignal) {
    this.client = client;
    this.queryKey = queryKey;
    this.meta = meta;
    this.#signal = signal;
  }
  get signal(): AbortSignal {
    return this.#signal.read();
  }
}

function isMaker<T>(value: T | (() => T | undefined)): value is () => T | undefined {
  return typeof value === "function";
}
function initialState<T>(options: QueryConfig<T>): QueryState<T> {
  const given = options.initialData;
  const data = given === undefined ? undefined : isMaker(given) ? given() : given;
  const at = data === undefined ? 0 : typeof options.initialDataUpdatedAt === "function" ? options.initialDataUpdatedAt() : options.initialDataUpdatedAt;
  return {
    data,
    dataUpdateCount: 0,
    dataUpdatedAt: at ?? timeoutManager.now(),
    error: null,
    errorUpdateCount: 0,
    errorUpdatedAt: 0,
    fetchFailureCount: 0,
    fetchFailureReason: null,
    fetchDirection: undefined,
    isInvalidated: false,
    status: data === undefined ? "pending" : "success",
    fetchStatus: "idle",
  };
}
/** The state of a query that begins to ask. */
export function fetchingState<T>(state: QueryState<T>, networkMode: NetworkMode | undefined): QueryState<T> {
  const first = state.data === undefined;
  return {
    ...state,
    fetchFailureCount: 0,
    fetchFailureReason: null,
    fetchStatus: canFetch(networkMode) ? "fetching" : "paused",
    error: first ? null : state.error,
    status: first ? "pending" : state.status,
  };
}
/** The new data with what did not change taken from the old. */
export function shareData<T>(previous: T | undefined, next: T, sharing: boolean | ((previous: T | undefined, next: T) => T)): T {
  if (typeof sharing === "function") return sharing(previous, next);
  return sharing && previous !== undefined ? replaceEqualDeep(previous, next) : next;
}

export class Query<T> extends Removable implements AnyQuery {
  readonly queryKey: QueryKey;
  readonly queryHash: string;
  options: QueryConfig<T>;
  state: QueryState<T>;
  readonly #client: QueryClient;
  readonly #cache: QueryCache;
  #observers: QueryWatcher<T>[] = [];
  #initial: QueryState<T>;
  #before: QueryState<T> | undefined = undefined;
  #retryer: Retryer<T> | undefined = undefined;
  #signal: LazySignal | undefined = undefined;

  constructor(client: QueryClient, cache: QueryCache, options: QueryConfig<T>, state?: QueryState<T>) {
    super();
    this.#client = client;
    this.#cache = cache;
    this.queryKey = options.queryKey;
    this.queryHash = options.queryHash;
    this.options = options;
    this.updateGcTime(options.gcTime);
    this.#initial = initialState(options);
    this.state = state ?? this.#initial;
    this.scheduleGc();
  }
  get meta(): QueryMeta | undefined {
    return this.options.meta;
  }
  setOptions(options: QueryConfig<T>): void {
    this.options = options;
    this.updateGcTime(options.gcTime);
    if (this.state.data !== undefined) return;
    // A query that began without data takes the first initial data that comes.
    const initial = initialState(options);
    if (initial.data === undefined) return;
    this.setState({ ...this.state, data: initial.data, dataUpdatedAt: initial.dataUpdatedAt, error: null, isInvalidated: false, status: "success" });
    this.#initial = initial;
  }
  protected optionalRemove(): void {
    if (this.#observers.length === 0 && this.state.fetchStatus === "idle") this.#cache.remove(this);
  }

  /** Puts data by hand; what comes from a request goes through here too. */
  setData(data: T, updatedAt?: number, manual = true): T {
    const kept = shareData(this.state.data, data, this.options.structuralSharing), state = this.state;
    const next: QueryState<T> = {
      ...state,
      data: kept,
      dataUpdateCount: state.dataUpdateCount + 1,
      dataUpdatedAt: updatedAt ?? timeoutManager.now(),
      error: null,
      isInvalidated: false,
      status: "success",
      fetchStatus: manual ? state.fetchStatus : "idle",
      fetchFailureCount: manual ? state.fetchFailureCount : 0,
      fetchFailureReason: manual ? state.fetchFailureReason : null,
    };
    // A request that is cancelled later must not undo what was put by hand meanwhile.
    this.#before = manual ? next : undefined;
    this.#change(next, { type: "success", data: kept, manual });
    return kept;
  }
  setState(state: QueryState<T>): void {
    this.#change(state, { type: "setState" });
  }
  cancel(options?: CancelOptions): Promise<void> {
    const retryer = this.#retryer;
    if (retryer === undefined) return Promise.resolve();
    retryer.cancel(options);
    return retryer.promise.then(ignore, ignore);
  }
  override destroy(): void {
    super.destroy();
    this.cancel({ silent: true });
  }
  reset(): void {
    this.destroy();
    this.setState(this.#initial);
  }
  invalidate(): void {
    if (!this.state.isInvalidated) this.#change({ ...this.state, isInvalidated: true }, { type: "invalidate" });
  }

  isActive(): boolean {
    return this.#observers.some((observer) => observer.isEnabled());
  }
  isDisabled(): boolean {
    if (this.#observers.length > 0) return !this.isActive();
    return this.options.isSkipped || !this.isFetched();
  }
  isFetched(): boolean {
    return this.state.dataUpdateCount + this.state.errorUpdateCount > 0;
  }
  isStatic(): boolean {
    return this.#observers.some((observer) => observer.isStatic());
  }
  isStale(): boolean {
    if (this.#observers.length > 0) return this.#observers.some((observer) => observer.isStale());
    return this.state.data === undefined || this.state.isInvalidated;
  }
  isStaleByTime(staleTime: StaleTime = 0): boolean {
    if (this.state.data === undefined) return true;
    if (staleTime === "static") return false;
    return this.state.isInvalidated || this.state.dataUpdatedAt + staleTime <= timeoutManager.now();
  }

  onFocus(): void {
    this.#observers.find((observer) => observer.shouldFetchOnWindowFocus())?.refetchOnEvent();
    this.#retryer?.continue();
  }
  onOnline(): void {
    this.#observers.find((observer) => observer.shouldFetchOnReconnect())?.refetchOnEvent();
    this.#retryer?.continue();
  }
  addObserver(observer: QueryWatcher<T>): void {
    if (this.#observers.includes(observer)) return;
    this.#observers.push(observer);
    this.clearGcTimeout();
    this.#cache.notify({ type: "observerAdded", query: this });
  }
  removeObserver(observer: QueryWatcher<T>): void {
    const at = this.#observers.indexOf(observer);
    if (at < 0) return;
    this.#observers.splice(at, 1);
    if (this.#observers.length === 0) {
      // Nobody waits: a request that can be cancelled is, and one that cannot ends without trying again.
      if (this.#signal?.wasRead === true || (this.state.fetchStatus === "paused" && this.state.status === "pending")) this.#retryer?.cancel({ revert: true });
      else this.#retryer?.cancelRetry();
      this.scheduleGc();
    }
    this.#cache.notify({ type: "observerRemoved", query: this });
  }
  getObserversCount(): number {
    return this.#observers.length;
  }

  async refetch(options?: FetchOptions): Promise<void> {
    await this.fetch(undefined, options);
  }
  /** One request at a time: who asks during one waits for the same answer. */
  async fetch(options?: QueryConfig<T>, fetchOptions?: FetchOptions): Promise<T> {
    const current = this.#retryer;
    if (this.state.fetchStatus !== "idle" && current !== undefined && current.status() !== "rejected") {
      if (this.state.data !== undefined && fetchOptions?.cancelRefetch === true) this.cancel({ silent: true });
      else {
        current.continueRetry();
        return current.promise;
      }
    }
    if (options !== undefined) this.setOptions(options);
    if (this.options.run === undefined && !this.options.isSkipped) {
      const observer = this.#observers.find((one) => one.options.run !== undefined);
      if (observer !== undefined) this.setOptions(observer.options);
    }
    const config = this.options, direction = fetchOptions?.direction, signal = new LazySignal(), data = this.state.data;
    this.#before = this.state;
    this.#change({ ...fetchingState(this.state, config.networkMode), fetchDirection: direction }, { type: "fetch", direction });
    const retryer = new Retryer<T>({
      run: () => {
        if (config.run === undefined || config.isSkipped) throw new Error(`Missing queryFn: '${this.queryHash}'`);
        signal.wasRead = false;
        return config.run({ client: this.#client, data, fetchOptions, signal });
      },
      canRun: () => true,
      onCancel: (error) => {
        if (error.revert) this.setState({ ...(this.#before ?? this.state), fetchStatus: "idle" });
        signal.abort();
      },
      onFail: (failureCount, error) =>
        this.#change({ ...this.state, fetchFailureCount: failureCount, fetchFailureReason: error }, { type: "failed", failureCount, error }),
      onPause: () => this.#change({ ...this.state, fetchStatus: "paused" }, { type: "pause" }),
      onContinue: () => this.#change({ ...this.state, fetchStatus: "fetching" }, { type: "continue" }),
      retry: config.retry ?? 3,
      retryDelay: config.retryDelay,
      networkMode: config.networkMode,
    });
    this.#signal = signal;
    this.#retryer = retryer;
    try {
      const answer = await retryer.start();
      if (answer === undefined) throw new Error(`${this.queryHash} data is undefined`);
      this.setData(answer, undefined, false);
      this.#cache.config.onSuccess?.(answer, this);
      this.#cache.config.onSettled?.(answer, this.state.error, this);
      return answer;
    } catch (thrown) {
      if (thrown instanceof CancelledError) {
        // Cancelled for another request: its answer is this one's too.
        if (thrown.silent && this.#retryer !== undefined) return this.#retryer.promise;
        if (thrown.revert) {
          if (this.state.data === undefined) throw thrown;
          return this.state.data;
        }
      }
      const error = toError(thrown), state = this.state;
      this.#change({
        ...state,
        error,
        errorUpdateCount: state.errorUpdateCount + 1,
        errorUpdatedAt: timeoutManager.now(),
        fetchFailureCount: state.fetchFailureCount + 1,
        fetchFailureReason: error,
        fetchStatus: "idle",
        status: "error",
        isInvalidated: true,
      }, { type: "error", error });
      this.#cache.config.onError?.(error, this);
      this.#cache.config.onSettled?.(this.state.data, error, this);
      throw error;
    } finally {
      if (this.#retryer === retryer) {
        this.#retryer = undefined;
        this.#signal = undefined;
      }
      if (this.#observers.length === 0) this.scheduleGc();
    }
  }

  #change(state: QueryState<T>, action: QueryAction): void {
    this.state = state;
    if (this.#observers.length > 0 || this.#cache.hasListeners()) this.#tell(action);
  }
  #tell(action: QueryAction): void {
    notifyManager.batch(() => {
      for (const observer of this.#observers.slice()) observer.onQueryUpdate();
      this.#cache.notify({ type: "updated", query: this, action });
    });
  }
}
