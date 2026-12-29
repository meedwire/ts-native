import { isValidTimeout, timeoutManager, type Timer } from "./timers.ts";

const DEFAULT_GC_TIME = 5 * 60 * 1000;

/** What leaves its cache by itself when nobody uses it for `gcTime`. */
export abstract class Removable {
  gcTime = 0;
  #timer: Timer | undefined = undefined;

  destroy(): void {
    this.clearGcTimeout();
  }
  protected scheduleGc(): void {
    this.clearGcTimeout();
    if (isValidTimeout(this.gcTime)) this.#timer = timeoutManager.idle(() => this.optionalRemove(), this.gcTime);
  }
  /** The longest time asked for wins. */
  protected updateGcTime(gcTime: number | undefined): void {
    this.gcTime = Math.max(this.gcTime, gcTime ?? DEFAULT_GC_TIME);
  }
  protected clearGcTimeout(): void {
    this.#timer?.cancel();
    this.#timer = undefined;
  }
  protected abstract optionalRemove(): void;
}
