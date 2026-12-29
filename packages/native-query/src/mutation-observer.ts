import type { QueryClient } from "./client.ts";
import { hashKey } from "./key.ts";
import { idleState, mutationConfig, unhandled, type Mutation, type MutationActionType, type MutationState, type MutationWatcher } from "./mutation.ts";
import { notifyManager } from "./notify.ts";
import { Subscribable } from "./subscribable.ts";
import type { MutateOptions, MutationFunctionContext, MutationOptions } from "./types.ts";

export type MutateFunction<T, E = Error, V = void, C = unknown> = (variables: V, options?: MutateOptions<T, Error, V, C>) => Promise<T>;
export interface MutationResultBase<T, V, C> extends MutationState<T, V, C> {
  readonly isIdle: boolean;
  readonly isPending: boolean;
  readonly isSuccess: boolean;
  readonly isError: boolean;
  readonly mutate: MutateFunction<T, Error, V, C>;
  readonly reset: () => void;
}
interface Idle {
  readonly status: "idle"; readonly data: undefined; readonly error: null; readonly variables: undefined;
  readonly isIdle: true; readonly isPending: false; readonly isSuccess: false; readonly isError: false;
}
interface Pending<V> {
  readonly status: "pending"; readonly data: undefined; readonly error: null; readonly variables: V;
  readonly isIdle: false; readonly isPending: true; readonly isSuccess: false; readonly isError: false;
}
interface Success<T, V> {
  readonly status: "success"; readonly data: T; readonly error: null; readonly variables: V;
  readonly isIdle: false; readonly isPending: false; readonly isSuccess: true; readonly isError: false;
}
interface Failed<V> {
  readonly status: "error"; readonly data: undefined; readonly error: Error; readonly variables: V;
  readonly isIdle: false; readonly isPending: false; readonly isSuccess: false; readonly isError: true;
}
export type MutationOutcome<T, V> = Idle | Pending<V> | Success<T, V> | Failed<V>;
/** The state of a mutation by its `status`, or by any of its `is...`: once one is known, so are `data`, `error` and `variables`. */
export type MutationObserverResult<T, E = Error, V = void, C = unknown> = MutationResultBase<T, V, C> & MutationOutcome<T, V>;

/** They hold by construction: `Mutation` changes the status together with the fields that go with it. */
function resultOf<T, V, C>(state: MutationState<T, V, C>, mutate: MutateFunction<T, Error, V, C>, reset: () => void): MutationObserverResult<T, Error, V, C>;
function resultOf<T, V, C>(state: MutationState<T, V, C>, mutate: MutateFunction<T, Error, V, C>, reset: () => void): MutationResultBase<T, V, C> {
  const { context, data, error, failureCount, failureReason, isPaused, status, variables, submittedAt } = state;
  return {
    context, data, error, failureCount, failureReason, isPaused, status, variables, submittedAt,
    isIdle: status === "idle", isPending: status === "pending", isSuccess: status === "success", isError: status === "error", mutate, reset,
  };
}

/** Follows the last mutation that it started. */
export class MutationObserver<T, E = Error, V = void, C = unknown> extends Subscribable<(result: MutationObserverResult<T, Error, V, C>) => void> implements MutationWatcher {
  options: MutationOptions<T, Error, V, C>;
  readonly #client: QueryClient;
  #mutation: Mutation<T, V, C> | undefined = undefined;
  #given: MutateOptions<T, Error, V, C> | undefined = undefined;
  #result: MutationObserverResult<T, Error, V, C>;

  constructor(client: QueryClient, options: MutationOptions<T, Error, V, C>) {
    super();
    this.#client = client;
    this.options = mutationConfig(options, client.getMutationDefaults(options.mutationKey));
    this.#result = resultOf<T, V, C>(idleState<T, V, C>(), this.mutate, this.reset);
  }
  /** Starts a mutation. The callbacks given here run after the ones of the options, and only for the last mutation, while somebody listens. */
  readonly mutate: MutateFunction<T, Error, V, C> = (variables, options) => {
    this.#given = options;
    this.#mutation?.removeObserver(this);
    const mutation = this.#client.getMutationCache().build(this.#client, this.options);
    this.#mutation = mutation;
    mutation.addObserver(this);
    return mutation.execute(variables);
  };
  /** Forgets the last mutation, which goes on by itself. */
  readonly reset = (): void => {
    this.#mutation?.removeObserver(this);
    this.#mutation = undefined;
    this.#updateResult();
    this.#tell(undefined);
  };
  setOptions(options: MutationOptions<T, Error, V, C>): void {
    const before = this.options.mutationKey;
    this.options = mutationConfig(options, this.#client.getMutationDefaults(options.mutationKey));
    this.#client.getMutationCache().notify({ type: "observerOptionsUpdated", mutation: this.#mutation });
    const now = this.options.mutationKey;
    if (before !== undefined && now !== undefined && hashKey(before) !== hashKey(now)) this.reset();
    else if (this.#mutation?.state.status === "pending") this.#mutation.setOptions(this.options);
  }
  getCurrentResult(): MutationObserverResult<T, Error, V, C> {
    return this.#result;
  }
  onMutationUpdate(action: MutationActionType): void {
    this.#updateResult();
    this.#tell(action);
  }

  protected override onSubscribe(): void {
    if (this.listeners.size !== 1 || this.#mutation === undefined) return;
    this.#mutation.addObserver(this);
    this.#updateResult();
  }
  protected override onUnsubscribe(): void {
    if (!this.hasListeners()) this.#mutation?.removeObserver(this);
  }
  #updateResult(): void {
    this.#result = resultOf<T, V, C>(this.#mutation?.state ?? idleState<T, V, C>(), this.mutate, this.reset);
  }
  #tell(action: MutationActionType | undefined): void {
    notifyManager.batch(() => {
      const result = this.#result, given = this.#given;
      if (given !== undefined && this.hasListeners()) {
        const context: MutationFunctionContext = { client: this.#client, meta: this.options.meta, mutationKey: this.options.mutationKey };
        if (action === "success" && result.isSuccess) {
          guarded(() => given.onSuccess?.(result.data, result.variables, result.context, context));
          guarded(() => given.onSettled?.(result.data, null, result.variables, result.context, context));
        } else if (action === "error" && result.isError) {
          guarded(() => given.onError?.(result.error, result.variables, result.context, context));
          guarded(() => given.onSettled?.(undefined, result.error, result.variables, result.context, context));
        }
      }
      this.listeners.forEach((listener) => listener(result));
    });
  }
}
function guarded(callback: () => unknown): void {
  try {
    callback();
  } catch (thrown) {
    unhandled(thrown);
  }
}
