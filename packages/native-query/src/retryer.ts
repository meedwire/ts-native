import { JSON } from "native:json";
import { focusManager, onlineManager } from "./environment.ts";
import { timeoutManager } from "./timers.ts";

export type NetworkMode = "online" | "always" | "offlineFirst";
export type RetryValue = boolean | number | ((failureCount: number, error: Error) => boolean);
export type RetryDelayValue = number | ((failureCount: number, error: Error) => number);
export interface CancelOptions {
  /** Puts back the state from before the request. */
  readonly revert?: boolean;
  /** Says nothing to who observes. */
  readonly silent?: boolean;
}

export class CancelledError extends Error {
  readonly revert: boolean;
  readonly silent: boolean;
  constructor(options?: CancelOptions) {
    super("CancelledError");
    this.revert = options?.revert ?? false;
    this.silent = options?.silent ?? false;
  }
}
export function isCancelledError(value: unknown): value is CancelledError {
  return value instanceof CancelledError;
}

/** JavaScript throws anything; an `error` here is always an `Error`, with what was thrown in `cause`. */
export function toError(thrown: unknown): Error {
  return thrown instanceof Error ? thrown : new ThrownValue(typeof thrown === "string" ? thrown : JSON.stringify(thrown) ?? "undefined", thrown);
}
/** What was thrown and is not an error. A class, because the options of `new Error` are not in the binary (KNOWN_ISSUES §76). */
class ThrownValue extends Error {
  override readonly cause: unknown;
  constructor(message: string, cause: unknown) {
    super(message);
    this.cause = cause;
  }
}
/** For a promise that somebody else also waits for. */
export const ignore = (): void => {};

export function canFetch(networkMode: NetworkMode | undefined): boolean {
  return (networkMode ?? "online") === "online" ? onlineManager.isOnline() : true;
}

export interface RetryerConfig<T> {
  readonly run: () => T | Promise<T>;
  readonly canRun: () => boolean;
  readonly onCancel?: (error: CancelledError) => void;
  readonly onFail: (failureCount: number, error: Error) => void;
  readonly onPause: () => void;
  readonly onContinue: () => void;
  readonly retry: RetryValue;
  readonly retryDelay: RetryDelayValue | undefined;
  readonly networkMode: NetworkMode | undefined;
}

/** One request and its repetitions, seen from outside as a single promise. */
export class Retryer<T> {
  readonly promise: Promise<T>;
  readonly #config: RetryerConfig<T>;
  #status: "pending" | "resolved" | "rejected" = "pending";
  #failures = 0;
  #noMoreRetries = false;
  #wake: (() => void) | undefined = undefined;
  #settle: (value: T) => void = ignore;
  #fail: (error: Error) => void = ignore;

  constructor(config: RetryerConfig<T>) {
    this.#config = config;
    this.promise = new Promise<T>((resolve, reject) => {
      this.#settle = resolve;
      this.#fail = reject;
    });
    this.promise.catch(ignore);
  }
  status(): "pending" | "resolved" | "rejected" {
    return this.#status;
  }
  cancel(options?: CancelOptions): void {
    if (this.#status !== "pending") return;
    const error = new CancelledError(options);
    this.#reject(error);
    this.#config.onCancel?.(error);
  }
  cancelRetry(): void {
    this.#noMoreRetries = true;
  }
  continueRetry(): void {
    this.#noMoreRetries = false;
  }
  /** Wakes a paused request, if what it waits for has come. */
  continue(): Promise<T> {
    this.#wake?.();
    return this.promise;
  }
  canStart(): boolean {
    return canFetch(this.#config.networkMode) && this.#config.canRun();
  }
  start(): Promise<T> {
    if (this.canStart()) this.#run();
    else this.#pause().then(() => this.#run());
    return this.promise;
  }

  #canContinue(): boolean {
    return focusManager.isFocused() && (this.#config.networkMode === "always" || onlineManager.isOnline()) && this.#config.canRun();
  }
  #resolve(value: T): void {
    if (this.#status !== "pending") return;
    this.#status = "resolved";
    this.#wake?.();
    this.#settle(value);
  }
  #reject(error: Error): void {
    if (this.#status !== "pending") return;
    this.#status = "rejected";
    this.#wake?.();
    this.#fail(error);
  }
  async #pause(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.#wake = () => {
        if (this.#status !== "pending" || this.#canContinue()) resolve();
      };
      this.#config.onPause();
    });
    this.#wake = undefined;
    if (this.#status === "pending") this.#config.onContinue();
  }
  #run(): void {
    if (this.#status !== "pending") return;
    this.#attempt().then((value) => this.#resolve(value)).catch((thrown: unknown) => this.#retry(toError(thrown)));
  }
  /** What `run` throws at once is a failure like any other. */
  #attempt(): Promise<T> {
    try {
      const answer = this.#config.run();
      return answer instanceof Promise ? answer : new Promise<T>((resolve) => resolve(answer));
    } catch (thrown) {
      return Promise.reject(thrown);
    }
  }
  async #retry(error: Error): Promise<void> {
    if (this.#status !== "pending") return;
    const { retry, retryDelay } = this.#config, failures = this.#failures;
    const delay = retryDelay === undefined ? Math.min(1000 * 2 ** failures, 30000) : typeof retryDelay === "function" ? retryDelay(failures, error) : retryDelay;
    const again = typeof retry === "boolean" ? retry : typeof retry === "number" ? failures < retry : retry(failures, error);
    if (this.#noMoreRetries || !again) {
      this.#reject(error);
      return;
    }
    this.#failures += 1;
    this.#config.onFail(this.#failures, error);
    await new Promise<void>((resolve) => {
      timeoutManager.after(resolve, delay);
    });
    if (!this.#canContinue()) await this.#pause();
    if (this.#noMoreRetries) this.#reject(error);
    else this.#run();
  }
}
