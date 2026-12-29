// The hooks that change what the server has.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  MutationObserver, notifyManager, type MutateFunction, type MutateOptions, type MutationFilters, type MutationObserverResult, type MutationOptions, type MutationOutcome, type MutationState, type QueryClient,
} from "@meedwire/native-query";
import { useQueryClient } from "./client.ts";

export type UseMutationOptions<T = unknown, E = Error, V = void, C = unknown> = MutationOptions<T, E, V, C>;
/** Starts it and does not wait: what fails is in the result and in the callbacks. */
export type UseMutateFunction<T = unknown, E = Error, V = void, C = unknown> = (variables: V, options?: MutateOptions<T, E, V, C>) => void;
interface MutationResultBase<T, E, V, C> extends MutationState<T, V, C> {
  readonly isIdle: boolean;
  readonly isPending: boolean;
  readonly isSuccess: boolean;
  readonly isError: boolean;
  readonly mutate: UseMutateFunction<T, E, V, C>;
  readonly mutateAsync: MutateFunction<T, E, V, C>;
  readonly reset: () => void;
}
export type UseMutationResult<T = unknown, E = Error, V = void, C = unknown> = MutationResultBase<T, E, V, C> & MutationOutcome<T, V>;

/** What the observer tells, with the `mutate` of a component. The cases are the same: they come from there. */
function shownOf<T, E, V, C>(result: MutationObserverResult<T, E, V, C>, mutate: UseMutateFunction<T, E, V, C>): UseMutationResult<T, E, V, C>;
function shownOf<T, E, V, C>(result: MutationObserverResult<T, E, V, C>, mutate: UseMutateFunction<T, E, V, C>): MutationResultBase<T, E, V, C> {
  const { context, data, error, failureCount, failureReason, isPaused, status, variables, submittedAt, isIdle, isPending, isSuccess, isError, reset } = result;
  return { context, data, error, failureCount, failureReason, isPaused, status, variables, submittedAt, isIdle, isPending, isSuccess, isError, mutate, mutateAsync: result.mutate, reset };
}
function ignore(): void {}

export function useMutation<T = unknown, E = Error, V = void, C = unknown>(options: UseMutationOptions<T, E, V, C>, client?: QueryClient): UseMutationResult<T, E, V, C> {
  const used = useQueryClient(client), [observer] = useState(() => new MutationObserver<T, E, V, C>(used, options));
  useEffect(() => { observer.setOptions(options); }, [observer, options]);
  const result = useSyncExternalStore(useCallback((changed: () => void) => observer.subscribe(notifyManager.batchCalls(changed)), [observer]), () => observer.getCurrentResult());
  const mutate = useCallback((variables: V, given?: MutateOptions<T, E, V, C>): void => { observer.mutate(variables, given).catch(ignore); }, [observer]);
  return shownOf(result, mutate);
}

/** How many mutations are going on now; with filters, of those. */
export function useIsMutating(filters?: MutationFilters, client?: QueryClient): number {
  const used = useQueryClient(client), cache = used.getMutationCache();
  return useSyncExternalStore(useCallback((changed: () => void) => cache.subscribe(notifyManager.batchCalls(changed)), [cache]), () => used.isMutating(filters));
}
