import type { FetchDirection, FetchStatus, QueryResultKey, QueryStatus, RefetchOptions } from "./types.ts";

/** What a result says. All the rest is worked out from it. */
export interface ResultState<S> {
  readonly status: QueryStatus;
  readonly fetchStatus: FetchStatus;
  readonly data: S | undefined;
  readonly dataUpdatedAt: number;
  readonly error: Error | null;
  readonly errorUpdatedAt: number;
  readonly errorUpdateCount: number;
  readonly failureCount: number;
  readonly failureReason: Error | null;
  readonly isFetched: boolean;
  readonly isFetchedAfterMount: boolean;
  readonly isPlaceholderData: boolean;
  readonly isStale: boolean;
  readonly isEnabled: boolean;
  /** Of an infinite query: the page of the last request, and whether there are others. */
  readonly direction: FetchDirection | undefined;
  readonly hasNextPage: boolean;
  readonly hasPreviousPage: boolean;
}
/** What a result can do; the functions are the same for the whole life of the observer. */
export interface ResultActions<S> {
  readonly refetch: (options?: RefetchOptions) => Promise<QueryObserverResult<S>>;
}
export interface PagesActions<S> extends ResultActions<S> {
  readonly fetchNextPage: (options?: RefetchOptions) => Promise<InfiniteQueryObserverResult<S>>;
  readonly fetchPreviousPage: (options?: RefetchOptions) => Promise<InfiniteQueryObserverResult<S>>;
}
export type ReadListener = (key: QueryResultKey) => void;

/** The value of one property of a result, to see whether it changed. The functions never do. */
export function valueOf<S>(state: ResultState<S>, key: QueryResultKey): unknown {
  const fetching = state.fetchStatus === "fetching", pending = state.status === "pending", failed = state.status === "error";
  switch (key) {
    case "status": return state.status;
    case "fetchStatus": return state.fetchStatus;
    case "data": return state.data;
    case "dataUpdatedAt": return state.dataUpdatedAt;
    case "error": return state.error;
    case "errorUpdatedAt": return state.errorUpdatedAt;
    case "errorUpdateCount": return state.errorUpdateCount;
    case "failureCount": return state.failureCount;
    case "failureReason": return state.failureReason;
    case "isPending": return pending;
    case "isSuccess": return state.status === "success";
    case "isError": return failed;
    case "isLoading": return fetching && pending;
    case "isInitialLoading": return fetching && pending;
    case "isFetching": return fetching;
    case "isRefetching": return fetching && !pending && state.direction === undefined;
    case "isPaused": return state.fetchStatus === "paused";
    case "isLoadingError": return failed && state.data === undefined;
    case "isRefetchError": return failed && state.data !== undefined && state.direction === undefined;
    case "isFetched": return state.isFetched;
    case "isFetchedAfterMount": return state.isFetchedAfterMount;
    case "isPlaceholderData": return state.isPlaceholderData;
    case "isStale": return state.isStale;
    case "isEnabled": return state.isEnabled;
    case "hasNextPage": return state.hasNextPage;
    case "hasPreviousPage": return state.hasPreviousPage;
    case "isFetchingNextPage": return fetching && state.direction === "forward";
    case "isFetchingPreviousPage": return fetching && state.direction === "backward";
    case "isFetchNextPageError": return failed && state.direction === "forward";
    case "isFetchPreviousPageError": return failed && state.direction === "backward";
    case "refetch": case "fetchNextPage": case "fetchPreviousPage": return undefined;
  }
}
export function sameResult<S>(a: ResultState<S>, b: ResultState<S>): boolean {
  return a.data === b.data && a.status === b.status && a.fetchStatus === b.fetchStatus && a.dataUpdatedAt === b.dataUpdatedAt && a.error === b.error
    && a.errorUpdatedAt === b.errorUpdatedAt && a.errorUpdateCount === b.errorUpdateCount && a.failureCount === b.failureCount
    && a.failureReason === b.failureReason && a.isFetched === b.isFetched && a.isFetchedAfterMount === b.isFetchedAfterMount
    && a.isPlaceholderData === b.isPlaceholderData && a.isStale === b.isStale && a.isEnabled === b.isEnabled && a.direction === b.direction
    && a.hasNextPage === b.hasNextPage && a.hasPreviousPage === b.hasPreviousPage;
}

/** A result: each property is read when asked for, and may tell who listens that it was. */
export class ResultView<S> {
  readonly #state: ResultState<S>;
  readonly #actions: ResultActions<S>;
  readonly #onRead: ReadListener | undefined;
  constructor(state: ResultState<S>, actions: ResultActions<S>, onRead?: ReadListener) {
    this.#state = state;
    this.#actions = actions;
    this.#onRead = onRead;
  }
  static stateOf<S>(view: ResultView<S>): ResultState<S> {
    return view.#state;
  }
  /** Whether two results say the same and act on the same observer. */
  static same<S>(a: ResultView<S>, b: ResultView<S>): boolean {
    return a.#actions === b.#actions && sameResult(a.#state, b.#state);
  }
  protected told(key: QueryResultKey): ResultState<S> {
    this.#onRead?.(key);
    return this.#state;
  }
  get status(): QueryStatus { return this.told("status").status; }
  get fetchStatus(): FetchStatus { return this.told("fetchStatus").fetchStatus; }
  get data(): S | undefined { return this.told("data").data; }
  get dataUpdatedAt(): number { return this.told("dataUpdatedAt").dataUpdatedAt; }
  get error(): Error | null { return this.told("error").error; }
  get errorUpdatedAt(): number { return this.told("errorUpdatedAt").errorUpdatedAt; }
  get errorUpdateCount(): number { return this.told("errorUpdateCount").errorUpdateCount; }
  get failureCount(): number { return this.told("failureCount").failureCount; }
  get failureReason(): Error | null { return this.told("failureReason").failureReason; }
  get isPending(): boolean { return this.told("isPending").status === "pending"; }
  get isSuccess(): boolean { return this.told("isSuccess").status === "success"; }
  get isError(): boolean { return this.told("isError").status === "error"; }
  /** The first request is in progress and there is nothing to show. */
  get isLoading(): boolean { const state = this.told("isLoading"); return state.status === "pending" && state.fetchStatus === "fetching"; }
  get isInitialLoading(): boolean { const state = this.told("isInitialLoading"); return state.status === "pending" && state.fetchStatus === "fetching"; }
  get isFetching(): boolean { return this.told("isFetching").fetchStatus === "fetching"; }
  get isRefetching(): boolean { const state = this.told("isRefetching"); return state.status !== "pending" && state.fetchStatus === "fetching" && state.direction === undefined; }
  get isPaused(): boolean { return this.told("isPaused").fetchStatus === "paused"; }
  get isLoadingError(): boolean { const state = this.told("isLoadingError"); return state.status === "error" && state.data === undefined; }
  get isRefetchError(): boolean { const state = this.told("isRefetchError"); return state.status === "error" && state.data !== undefined && state.direction === undefined; }
  get isFetched(): boolean { return this.told("isFetched").isFetched; }
  get isFetchedAfterMount(): boolean { return this.told("isFetchedAfterMount").isFetchedAfterMount; }
  get isPlaceholderData(): boolean { return this.told("isPlaceholderData").isPlaceholderData; }
  get isStale(): boolean { return this.told("isStale").isStale; }
  get isEnabled(): boolean { return this.told("isEnabled").isEnabled; }
  get refetch(): (options?: RefetchOptions) => Promise<QueryObserverResult<S>> { this.told("refetch"); return this.#actions.refetch; }
}
export class InfiniteResultView<S> extends ResultView<S> {
  readonly #pages: PagesActions<S>;
  constructor(state: ResultState<S>, actions: PagesActions<S>, onRead?: ReadListener) {
    super(state, actions, onRead);
    this.#pages = actions;
  }
  get hasNextPage(): boolean { return this.told("hasNextPage").hasNextPage; }
  get hasPreviousPage(): boolean { return this.told("hasPreviousPage").hasPreviousPage; }
  get isFetchingNextPage(): boolean { const state = this.told("isFetchingNextPage"); return state.fetchStatus === "fetching" && state.direction === "forward"; }
  get isFetchingPreviousPage(): boolean { const state = this.told("isFetchingPreviousPage"); return state.fetchStatus === "fetching" && state.direction === "backward"; }
  get isFetchNextPageError(): boolean { const state = this.told("isFetchNextPageError"); return state.status === "error" && state.direction === "forward"; }
  get isFetchPreviousPageError(): boolean { const state = this.told("isFetchPreviousPageError"); return state.status === "error" && state.direction === "backward"; }
  get fetchNextPage(): (options?: RefetchOptions) => Promise<InfiniteQueryObserverResult<S>> { this.told("fetchNextPage"); return this.#pages.fetchNextPage; }
  get fetchPreviousPage(): (options?: RefetchOptions) => Promise<InfiniteQueryObserverResult<S>> { this.told("fetchPreviousPage"); return this.#pages.fetchPreviousPage; }
}

interface Pending {
  readonly status: "pending"; readonly data: undefined; readonly error: null; readonly isPending: true; readonly isSuccess: false; readonly isError: false;
  readonly isLoadingError: false; readonly isRefetchError: false; readonly isPlaceholderData: false;
}
interface Success<S> {
  readonly status: "success"; readonly data: S; readonly error: null; readonly isPending: false; readonly isSuccess: true; readonly isError: false;
  readonly isLoading: false; readonly isLoadingError: false; readonly isRefetchError: false;
}
interface LoadingError {
  readonly status: "error"; readonly data: undefined; readonly error: Error; readonly isPending: false; readonly isSuccess: false; readonly isError: true;
  readonly isLoading: false; readonly isLoadingError: true; readonly isRefetchError: false; readonly isPlaceholderData: false;
}
interface RefetchError<S> {
  readonly status: "error"; readonly data: S; readonly error: Error; readonly isPending: false; readonly isSuccess: false; readonly isError: true;
  readonly isLoading: false; readonly isLoadingError: false; readonly isPlaceholderData: false;
}
type Told<S> = Pending | Success<S> | LoadingError | RefetchError<S>;
/** A result by its `status`, or by any of its `is...`: once one is known, so are `data` and `error`. */
export type QueryObserverResult<S, E = Error> = ResultView<S> & Told<S>;
export type InfiniteQueryObserverResult<S, E = Error> = InfiniteResultView<S> & Told<S>;

/** The view of a state as one of the cases above. They hold by construction: `createResult` never makes a state that is none of them. */
export function viewOf<S>(state: ResultState<S>, actions: ResultActions<S>, onRead?: ReadListener): QueryObserverResult<S>;
export function viewOf<S>(state: ResultState<S>, actions: ResultActions<S>, onRead?: ReadListener): ResultView<S> {
  return new ResultView<S>(state, actions, onRead);
}
export function infiniteViewOf<S>(state: ResultState<S>, actions: PagesActions<S>, onRead?: ReadListener): InfiniteQueryObserverResult<S>;
export function infiniteViewOf<S>(state: ResultState<S>, actions: PagesActions<S>, onRead?: ReadListener): InfiniteResultView<S> {
  return new InfiniteResultView<S>(state, actions, onRead);
}
