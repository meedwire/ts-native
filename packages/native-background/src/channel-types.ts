// What the parts of a channel between processes know of each other.

/** What came from another process: the key of the channel, and the message in JSON. */
export type Hears = (key: string, text: string) => void;
export interface Link {
  /** Gives a message to each other process that listens, without waiting for any. */
  tellOthers(key: string, text: string): void;
  /** Who gets what the others send, or that nobody here listens. */
  hear(hears: Hears | undefined): void;
}

/** The most bytes that a connection gives at once. */
export const PIECE = 65536;
/** One connection. Nothing here waits. */
export interface Line {
  /** Puts at `into` what came, up to `PIECE` bytes, and says how many: 0 for nothing yet, `undefined` when the other side is gone. */
  readNow(into: number): number | undefined;
  /** How many of the bytes at `from` the system took now; `undefined` when the other side is gone. */
  writeNow(from: number, bytes: number): number | undefined;
  /** If what `writeNow` took would be lost with the end of this process. */
  isWriting(): boolean;
  /** If the other side is this program and this person. */
  isOurs(): boolean;
  hangUp(): void;
}

/** A place where the system says that something happened, and a thread that sleeps there while the program goes on. */
export interface Events {
  /** Until something happens, `poke` is called or the time ends; `false` for the time. Until then the program stays open. */
  happens(ms: number | undefined): Promise<boolean>;
  poke(): void;
  /** The same as `happens`, with the program stopped: for its end. */
  pause(ms: number): void;
}
