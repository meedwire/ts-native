import type { QueryClient } from "./client.ts";
import type { MutationKey } from "./key.ts";
import type { MutationCache } from "./mutation-cache.ts";
import { notifyManager } from "./notify.ts";
import { Removable } from "./removable.ts";
import { Retryer, toError } from "./retryer.ts";
import { timeoutManager } from "./timers.ts";
import type { MutationDefaults, MutationFunctionContext, MutationMeta, MutationOptions, MutationScope, MutationStatus } from "./types.ts";

export interface MutationState<T, V, C> {
  /** What `onMutate` returned. */
  readonly context: C | undefined;
  readonly data: T | undefined;
  readonly error: Error | null;
  readonly failureCount: number;
  readonly failureReason: Error | null;
  readonly isPaused: boolean;
  readonly status: MutationStatus;
  readonly variables: V | undefined;
  readonly submittedAt: number;
}
export type MutationActionType = "pending" | "success" | "error" | "failed" | "pause" | "continue";

/** A mutation whose types are not known: what the filters and the events see. */
export interface AnyMutation {
  readonly mutationId: number;
  readonly state: MutationState<unknown, unknown, unknown>;
  get mutationKey(): MutationKey | undefined;
  get meta(): MutationMeta | undefined;
  get scope(): MutationScope | undefined;
  /** Goes on with a paused mutation. */
  resume(): Promise<void>;
  destroy(): void;
}
/** An observer as its mutation sees it. */
export interface MutationWatcher {
  onMutationUpdate(action: MutationActionType): void;
}

/** The options over the defaults. An option that is `undefined` is one that was not given. */
export function mutationConfig<T, V, C>(options: MutationOptions<T, Error, V, C>, defaults: MutationDefaults): MutationOptions<T, Error, V, C> {
  return {
    mutationFn: options.mutationFn,
    mutationKey: options.mutationKey,
    onMutate: options.onMutate,
    onSuccess: options.onSuccess ?? defaults.onSuccess,
    onError: options.onError ?? defaults.onError,
    onSettled: options.onSettled ?? defaults.onSettled,
    retry: options.retry ?? defaults.retry,
    retryDelay: options.retryDelay ?? defaults.retryDelay,
    networkMode: options.networkMode ?? defaults.networkMode,
    gcTime: options.gcTime ?? defaults.gcTime,
    scope: options.scope ?? defaults.scope,
    meta: options.meta ?? defaults.meta,
  };
}
export function idleState<T, V, C>(): MutationState<T, V, C> {
  return { context: undefined, data: undefined, error: null, failureCount: 0, failureReason: null, isPaused: false, status: "idle", variables: undefined, submittedAt: 0 };
}

export class Mutation<T, V, C> extends Removable implements AnyMutation {
  readonly mutationId: number;
  options: MutationOptions<T, Error, V, C>;
  state: MutationState<T, V, C> = idleState<T, V, C>();
  readonly #client: QueryClient;
  readonly #cache: MutationCache;
  #observers: MutationWatcher[] = [];
  #retryer: Retryer<T> | undefined = undefined;

  constructor(client: QueryClient, cache: MutationCache, mutationId: number, options: MutationOptions<T, Error, V, C>) {
    super();
    this.#client = client;
    this.#cache = cache;
    this.mutationId = mutationId;
    this.options = options;
    this.updateGcTime(options.gcTime);
    this.scheduleGc();
  }
  get mutationKey(): MutationKey | undefined {
    return this.options.mutationKey;
  }
  get meta(): MutationMeta | undefined {
    return this.options.meta;
  }
  get scope(): MutationScope | undefined {
    return this.options.scope;
  }
  setOptions(options: MutationOptions<T, Error, V, C>): void {
    this.options = options;
    this.updateGcTime(options.gcTime);
  }
  addObserver(observer: MutationWatcher): void {
    if (this.#observers.includes(observer)) return;
    this.#observers.push(observer);
    this.clearGcTimeout();
    this.#cache.notify({ type: "observerAdded", mutation: this });
  }
  removeObserver(observer: MutationWatcher): void {
    this.#observers = this.#observers.filter((one) => one !== observer);
    this.scheduleGc();
    this.#cache.notify({ type: "observerRemoved", mutation: this });
  }
  protected optionalRemove(): void {
    if (this.#observers.length > 0) return;
    if (this.state.status === "pending") this.scheduleGc();
    else this.#cache.remove(this);
  }
  async resume(): Promise<void> {
    await this.#retryer?.continue();
  }

  async execute(variables: V): Promise<T> {
    const context: MutationFunctionContext = { client: this.#client, meta: this.options.meta, mutationKey: this.options.mutationKey };
    const config = this.#cache.config;
    const retryer = new Retryer<T>({
      run: () => {
        const mutationFn = this.options.mutationFn;
        if (mutationFn === undefined) throw new Error("No mutationFn found");
        return mutationFn(variables, context);
      },
      canRun: () => this.#cache.canRun(this),
      onFail: (failureCount, failureReason) => this.#change({ ...this.state, failureCount, failureReason }, "failed"),
      onPause: () => this.#change({ ...this.state, isPaused: true }, "pause"),
      onContinue: () => this.#change({ ...this.state, isPaused: false }, "continue"),
      retry: this.options.retry ?? 0,
      retryDelay: this.options.retryDelay,
      networkMode: this.options.networkMode,
    });
    this.#retryer = retryer;
    const isPaused = !retryer.canStart();
    try {
      this.#begin(variables, undefined, isPaused);
      if (config.onMutate !== undefined) await config.onMutate(variables, this, context);
      const undo = await this.options.onMutate?.(variables, context);
      if (undo !== this.state.context) this.#begin(variables, undo, isPaused);
      const data = await retryer.start();
      await config.onSuccess?.(data, variables, this.state.context, this, context);
      await this.options.onSuccess?.(data, variables, this.state.context, context);
      await config.onSettled?.(data, null, variables, this.state.context, this, context);
      await this.options.onSettled?.(data, null, variables, this.state.context, context);
      this.#change({ ...this.state, data, error: null, failureCount: 0, failureReason: null, isPaused: false, status: "success" }, "success");
      return data;
    } catch (thrown) {
      const error = toError(thrown);
      await settle(() => config.onError?.(error, variables, this.state.context, this, context));
      await settle(() => this.options.onError?.(error, variables, this.state.context, context));
      await settle(() => config.onSettled?.(undefined, error, variables, this.state.context, this, context));
      await settle(() => this.options.onSettled?.(undefined, error, variables, this.state.context, context));
      const failureCount = this.state.failureCount + 1;
      this.#change({ ...this.state, data: undefined, error, failureCount, failureReason: error, isPaused: false, status: "error" }, "error");
      throw error;
    } finally {
      if (this.#retryer === retryer) this.#retryer = undefined;
      this.#cache.runNext(this);
    }
  }

  #begin(variables: V, context: C | undefined, isPaused: boolean): void {
    this.#change({ context, data: undefined, error: null, failureCount: 0, failureReason: null, isPaused, status: "pending", variables, submittedAt: timeoutManager.now() }, "pending");
  }
  #change(state: MutationState<T, V, C>, action: MutationActionType): void {
    this.state = state;
    if (this.#observers.length > 0 || this.#cache.hasListeners()) this.#tell(action);
  }
  #tell(action: MutationActionType): void {
    notifyManager.batch(() => {
      for (const observer of this.#observers) observer.onMutationUpdate(action);
      this.#cache.notify({ type: "updated", mutation: this, action: { type: action } });
    });
  }
}

/** An error in a callback does not stop the ones after it, and is not lost: it is told as a rejection that nobody handled. */
async function settle(callback: () => unknown): Promise<void> {
  try {
    await callback();
  } catch (thrown) {
    unhandled(thrown);
  }
}
export function unhandled(thrown: unknown): void {
  void Promise.reject(toError(thrown));
}
