import { setTimeout } from "native:timers";

type Callback = () => void;
type Runner = (callback: Callback) => void;

/** Holds the notifications of a batch and delivers them together, by default in the next turn of the loop. */
export class NotifyManager {
  #queue: Callback[] = [];
  #depth = 0;
  #notify: Runner | undefined = undefined;
  #batchNotify: Runner | undefined = undefined;
  #schedule: Runner = (callback) => {
    setTimeout(callback, 0);
  };

  batch<T>(callback: () => T): T {
    this.#depth += 1;
    try {
      return callback();
    } finally {
      this.#depth -= 1;
      if (this.#depth === 0) this.#flush();
    }
  }
  schedule(callback: Callback): void {
    if (this.#depth > 0) this.#queue.push(callback);
    else this.#schedule(() => this.#run(callback));
  }
  /** The same function, called later: what it is given now is what it gets then. */
  batchCalls<TArgs extends unknown[]>(callback: (...args: TArgs) => void): (...args: TArgs) => void {
    return (...args) => this.schedule(() => callback(...args));
  }
  /** Wraps each notification. */
  setNotifyFunction(run: Runner): void {
    this.#notify = run;
  }
  /** Wraps the notifications of a batch, together: the place for a UI to draw once. */
  setBatchNotifyFunction(run: Runner): void {
    this.#batchNotify = run;
  }
  /** Says when a batch is delivered. */
  setScheduler(run: Runner): void {
    this.#schedule = run;
  }
  #run(callback: Callback): void {
    if (this.#notify === undefined) callback();
    else this.#notify(callback);
  }
  #flush(): void {
    if (this.#queue.length === 0) return;
    const queue = this.#queue;
    this.#queue = [];
    const deliver = (): void => {
      for (const callback of queue) this.#run(callback);
    };
    this.#schedule(() => {
      if (this.#batchNotify === undefined) deliver();
      else this.#batchNotify(deliver);
    });
  }
}
export const notifyManager = new NotifyManager();
