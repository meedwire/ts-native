// What a store asks of the disk. It has a file of its own, without a system, so that each `disk.<system>.ts` can name it: inside them, "./disk.ts" is
// the file of the system itself.

/** One file, held open by one process. What fails throws; only a file that is not there is `undefined`. */
export interface Disk {
  /** The whole file, in a new array that the caller keeps; `undefined` when there is none or it is empty (the lock needs a file, so `diskAt` leaves an empty one). */
  read(): Uint8Array | undefined;
  /**
   * Adds `bytes` at the end, making the file if it is not there. All or nothing: when the system takes only a part (a full disk), the file is
   * cut back to what it was and this throws. It does not wait for the disk (`sync` does), but the bytes are already of the system: they outlive the process.
   */
  append(bytes: Uint8Array): void;
  /** Leaves only the first `length` bytes. */
  cut(length: number): void;
  /** Puts `bytes` in the place of the file: beside it, synced, and then with its name. The file is always whole, the old one or the new one. */
  replace(bytes: Uint8Array): void;
  /** Asks the system to put what was written in the drive; what that is worth at a loss of power depends on the system (see `Kv.flush`). */
  sync(): void;
  /** Keeps `bytes` that cannot be understood at `<path>.bad`, over the ones that were there. */
  keepBad(bytes: Uint8Array): void;
  /** Lets the file go. Nothing else is called after it. */
  close(): void;
}
