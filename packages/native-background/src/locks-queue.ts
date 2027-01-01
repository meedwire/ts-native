// The line for each lock inside a process: in the order of the requests, and only the first of a line asks the other processes.
import type { Claim, LockSystem } from "./locks-types.ts";

interface Request {
  readonly name: string;
  readonly isShared: boolean;
  isHeld: boolean;
  claim: Claim | undefined;
  readonly given: () => void;
  readonly failed: (error: unknown) => void;
}
/** A lock that was given. */
export interface Held { leave(): void }

export class LockQueue {
  readonly #system: LockSystem;
  /** Of all the names, the ones that have their lock and the ones that wait. */
  #requests: readonly Request[] = [];
  #isWatching = false;

  constructor(system: LockSystem) { this.#system = system; }

  /** Ends with the lock, or with `undefined` for `isNow` when it is not free. Aborting `signal` takes the request out of the line. */
  enter(name: string, isShared: boolean, isNow: boolean, signal: AbortSignal | undefined): Promise<Held | undefined> {
    return new Promise((done, fail) => {
      const giveUp = (): void => {
        if (request.isHeld) return;
        this.#leave(request);
        fail(signal?.reason);
      };
      const request: Request = {
        name, isShared, isHeld: false, claim: undefined,
        given: (): void => {
          signal?.removeEventListener("abort", giveUp);
          done({ leave: (): void => { this.#leave(request); } });
        },
        failed: fail,
      };
      this.#requests = [...this.#requests, request];
      signal?.addEventListener("abort", giveUp);
      this.#advance(name);
      if (!isNow || request.isHeld) return;
      this.#leave(request);
      done(undefined);
    });
  }

  #leave(request: Request): void {
    const wasAsking = request.claim !== undefined && !request.isHeld;
    this.#requests = this.#requests.filter((one) => one !== request);
    request.claim?.letGo();
    this.#advance(request.name);
    // Who waits for the system may have nothing more to wait for, and holds the program open.
    if (wasAsking) this.#system.poke();
  }

  /** Gives the lock of `name` to all that can have it now. */
  #advance(name: string): void {
    for (;;) {
      const line = this.#requests.filter((one) => one.name === name), next = line.find((one) => !one.isHeld);
      if (next === undefined || line.some((one) => one.isHeld && !(one.isShared && next.isShared))) return;
      try {
        next.claim ??= this.#system.claim(name, next.isShared);
        next.isHeld = next.claim.isTaken();
      } catch (error) {
        next.claim?.letGo();
        this.#requests = this.#requests.filter((one) => one !== next);
        next.failed(error);
        continue;
      }
      if (!next.isHeld) {
        void this.#watch();
        return;
      }
      next.given();
    }
  }

  async #watch(): Promise<void> {
    if (this.#isWatching) return;
    this.#isWatching = true;
    for (let asking = this.#asking(); asking.length > 0; asking = this.#asking()) {
      await this.#system.changes();
      for (const { name } of asking) this.#advance(name);
    }
    this.#isWatching = false;
  }
  #asking(): readonly Request[] { return this.#requests.filter((one) => one.claim !== undefined && !one.isHeld); }
}
