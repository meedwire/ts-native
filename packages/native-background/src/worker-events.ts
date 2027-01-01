// The events of the service worker, and who listens to them.
import { console } from "native:console";
import { Map } from "native:map";

export interface ExtendableEvent extends Event {
  /** The program goes on until `ends` does, and a rejection is a failure. As in the web, only while the event is being handled, or something it waits for still runs. */
  waitUntil(ends: Promise<unknown>): void;
}
export interface PeriodicSyncEvent extends ExtendableEvent { readonly tag: string }
export interface SyncEvent extends PeriodicSyncEvent {
  /** The last of three tries: what fails now does not run again. */
  readonly lastChance: boolean;
}

export type WorkerEvent = "activate" | "install" | "periodicsync" | "sync";
export type Listener = (event: SyncEvent) => void;

class Firing extends Event implements SyncEvent {
  readonly tag: string;
  readonly lastChance: boolean;
  private open = true;
  private readonly held: Promise<void>[] = [];
  private failed: { readonly why: unknown } | undefined;

  constructor(type: WorkerEvent, tag: string, lastChance: boolean) {
    super(type);
    this.tag = tag;
    this.lastChance = lastChance;
  }
  waitUntil(ends: Promise<unknown>): void {
    if (!this.open) throw new DOMException("the event is over: waitUntil is called while it is being handled", "InvalidStateError");
    this.held.push(ends.then((): void => {}, (why: unknown): void => { this.failed ??= { why }; }));
  }
  /** Ends with all that was held, also by what was held. */
  async over(): Promise<void> {
    for (let at = 0; at < this.held.length; at++) await this.held[at];
    this.open = false;
    if (this.failed !== undefined) throw this.failed.why;
  }
}

const listeners = new Map<WorkerEvent, Listener[]>();

export function listen(type: WorkerEvent, listener: Listener): void {
  const all = listeners.get(type) ?? [];
  if (!all.includes(listener)) listeners.set(type, [...all, listener]);
}
export function unlisten(type: WorkerEvent, listener: Listener): void { listeners.set(type, (listeners.get(type) ?? []).filter((one) => one !== listener)); }

/** Ends when all that the listeners wait for has, and rejects with the first of these that did. */
export function fire(type: WorkerEvent, tag = "", lastChance = false): Promise<void> {
  const event = new Firing(type, tag, lastChance);
  for (const listener of listeners.get(type) ?? []) {
    // As in the web: only what is given to `waitUntil` makes it a failure.
    try { listener(event); } catch (error) { console.error(error); }
  }
  return event.over();
}
