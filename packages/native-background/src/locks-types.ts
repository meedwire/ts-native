// What the line of a process asks of the system, for the locks that other processes may have.

/** One try for the lock of a name, against the other processes. */
export interface Claim {
  /** Takes it if nobody else has it now. Nothing here waits. */
  isTaken(): boolean;
  /** Gives it back, or gives up. */
  letGo(): void;
}
export interface LockSystem {
  claim(name: string, isShared: boolean): Claim;
  /** Until a claim that was not taken may be, or `poke` is called. The program stays open. */
  changes(): Promise<void>;
  poke(): void;
}
