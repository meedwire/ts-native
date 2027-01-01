// What the work in the background asks of the system. It names no system, so that each `host.<system>.ts` can take it from here.

/** Where the queue is kept. The text is one file, always whole: the old one or the new one. */
export interface QueueFile {
  read(): string | undefined;
  write(text: string): void;
  /** Runs `run` with no other process between what it reads and what it writes. */
  alone<T>(run: () => T): T;
}

export interface System {
  readonly file: QueueFile;
  now(): number;
  /** Runs `run` once after `ms`, in the place of what was asked before. With `Infinity` nothing waits here, and another process may still add to the file. */
  later(run: () => void, ms: number): void;
  /**
   * Asks the system to have the program running at `at`, also closed, and with a network: in ms, as `Date.now()`, and one that has passed is as soon as
   * the system can. It takes the place of what was asked before; `undefined` is for no more.
   */
  wakeAt(at: number | undefined): void;
  isOnline(): boolean;
  say(problem: string): void;
}
