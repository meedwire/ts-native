import { Map } from "native:map";
import { Set } from "native:set";
import type { QueryClient } from "./client.ts";
import { matchMutation } from "./filters.ts";
import { Mutation, type AnyMutation, type MutationActionType } from "./mutation.ts";
import { notifyManager } from "./notify.ts";
import { ignore } from "./retryer.ts";
import { Subscribable } from "./subscribable.ts";
import type { MutationFilters, MutationFunctionContext, MutationOptions } from "./types.ts";

export type MutationCacheNotifyEvent =
  | { readonly type: "updated"; readonly mutation: AnyMutation; readonly action: { readonly type: MutationActionType } }
  | { readonly type: "added" | "removed" | "observerAdded" | "observerRemoved"; readonly mutation: AnyMutation }
  | { readonly type: "observerOptionsUpdated"; readonly mutation: AnyMutation | undefined };
/** Called for every mutation, each before the callback of the same name of the mutation itself, which waits for it. */
export interface MutationCacheConfig {
  readonly onMutate?: (variables: unknown, mutation: AnyMutation, context: MutationFunctionContext) => unknown;
  readonly onSuccess?: (data: unknown, variables: unknown, onMutateResult: unknown, mutation: AnyMutation, context: MutationFunctionContext) => unknown;
  readonly onError?: (error: Error, variables: unknown, onMutateResult: unknown, mutation: AnyMutation, context: MutationFunctionContext) => unknown;
  readonly onSettled?: (data: unknown, error: Error | null, variables: unknown, onMutateResult: unknown, mutation: AnyMutation, context: MutationFunctionContext) => unknown;
}

export class MutationCache extends Subscribable<(event: MutationCacheNotifyEvent) => void> {
  readonly config: MutationCacheConfig;
  readonly #mutations = new Set<AnyMutation>();
  readonly #scopes = new Map<string, AnyMutation[]>();
  #lastId = 0;
  constructor(config: MutationCacheConfig = {}) {
    super();
    this.config = config;
  }

  /** A new mutation with these options, which already have the defaults in. */
  build<T, V, C>(client: QueryClient, options: MutationOptions<T, Error, V, C>): Mutation<T, V, C> {
    this.#lastId += 1;
    const mutation = new Mutation<T, V, C>(client, this, this.#lastId, options), scope = options.scope?.id;
    this.#mutations.add(mutation);
    if (scope !== undefined) {
      const queue = this.#scopes.get(scope);
      if (queue === undefined) this.#scopes.set(scope, [mutation]);
      else queue.push(mutation);
    }
    this.notify({ type: "added", mutation });
    return mutation;
  }
  remove(mutation: AnyMutation): void {
    const scope = mutation.scope?.id;
    if (this.#mutations.delete(mutation) && scope !== undefined) {
      const queue = this.#scopes.get(scope), at = queue?.indexOf(mutation) ?? -1;
      if (queue !== undefined && at >= 0) queue.splice(at, 1);
      if (queue?.length === 0) this.#scopes.delete(scope);
    }
    mutation.destroy();
    this.notify({ type: "removed", mutation });
  }
  /** In a scope only the oldest pending mutation runs. */
  canRun(mutation: AnyMutation): boolean {
    const scope = mutation.scope?.id;
    if (scope === undefined) return true;
    const first = this.#scopes.get(scope)?.find((one) => one.state.status === "pending");
    return first === undefined || first === mutation;
  }
  runNext(mutation: AnyMutation): void {
    const scope = mutation.scope?.id;
    if (scope !== undefined) this.#scopes.get(scope)?.find((one) => one !== mutation && one.state.isPaused)?.resume().catch(ignore);
  }
  clear(): void {
    notifyManager.batch(() => {
      const all = this.getAll();
      this.#mutations.clear();
      this.#scopes.clear();
      for (const mutation of all) {
        mutation.destroy();
        this.notify({ type: "removed", mutation });
      }
    });
  }
  getAll(): AnyMutation[] {
    return [...this.#mutations];
  }
  /** The first mutation of these filters; the key is the whole key unless `exact` is `false`. */
  find(filters: MutationFilters): AnyMutation | undefined {
    const wanted: MutationFilters = { ...filters, exact: filters.exact ?? true };
    return this.getAll().find((mutation) => matchMutation(wanted, mutation));
  }
  findAll(filters: MutationFilters = {}): AnyMutation[] {
    return this.getAll().filter((mutation) => matchMutation(filters, mutation));
  }
  notify(event: MutationCacheNotifyEvent): void {
    if (this.hasListeners()) this.#tell(event);
  }
  #tell(event: MutationCacheNotifyEvent): void {
    notifyManager.batch(() => this.listeners.forEach((listener) => listener(event)));
  }
  resumePausedMutations(): Promise<void> {
    return notifyManager.batch(() => {
      const paused = this.getAll().filter((mutation) => mutation.state.isPaused);
      return Promise.all(paused.map((mutation) => mutation.resume().catch(ignore))).then(ignore);
    });
  }
}
