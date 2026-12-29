import type { AxiosInterceptorManager, AxiosInterceptorOptions, InternalAxiosRequestConfig } from "./types.ts";

export interface Interceptor<V> {
  readonly id: number;
  readonly fulfilled?: ((value: V) => V | Promise<V>) | null;
  readonly rejected?: ((error: unknown) => V | Promise<V>) | null;
  readonly synchronous: boolean;
  readonly runWhen?: ((config: InternalAxiosRequestConfig) => boolean) | null;
}

export class InterceptorManager<V> implements AxiosInterceptorManager<V> {
  private nextId = 0;
  /** A new list for each change: a request under way keeps the one it began with. */
  handlers: readonly Interceptor<V>[] = [];

  use(fulfilled?: ((value: V) => V | Promise<V>) | null, rejected?: ((error: unknown) => V | Promise<V>) | null, options?: AxiosInterceptorOptions): number {
    const id = this.nextId++;
    this.handlers = [...this.handlers, { id, fulfilled, rejected, synchronous: options?.synchronous ?? false, runWhen: options?.runWhen }];
    return id;
  }

  eject(id: number): void {
    this.handlers = this.handlers.filter((one) => one.id !== id);
  }

  clear(): void {
    this.handlers = [];
  }
}

/** Where a chain stands: with a value, or with the error that nobody took yet. */
export type Step<V> = { ok: true; value: V } | { ok: false; error: unknown };

/** `then(fulfilled, rejected)` for each of them: the error of one goes to the next, not to its own `rejected`. */
export async function walk<V>(handlers: readonly Interceptor<V>[], start: Step<V>): Promise<Step<V>> {
  let step = start;
  for (const { fulfilled, rejected } of handlers) {
    try {
      if (step.ok) {
        if (fulfilled) step = { ok: true, value: await fulfilled(step.value) };
      } else if (rejected) step = { ok: true, value: await rejected(step.error) };
    } catch (error) {
      step = { ok: false, error };
    }
  }
  return step;
}
