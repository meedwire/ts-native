// The book of the releases: what each device did with each one, and what the publisher decided.
// It only changes by entries, and the same entries in the same order give the same book: keep them in a file and nothing else has to be saved.
import { Map } from "native:map";
import "native:string";
import type { DeviceEvent, Extra, FailedAt, HealthEvent, Step, StepEvent, UndoneBy } from "./steps.ts";

export interface Release {
  readonly id: string;
  readonly version: string;
  readonly channel: string;
  readonly platform: string;
  /** Of the signed order that published it. A device never goes to a lower one, unless its own was canceled. */
  readonly sequence: number;
  /** What the update does not replace: system, architecture and launcher. Only equal ones are offered. */
  readonly compatibility: string;
  /** False when it writes data that the version before cannot read. */
  readonly reversible: boolean;
  readonly extra?: Extra;
}

/** When the server pauses a release by itself: `devices` that finished, and more than `share` of them went wrong. */
export interface Brake { readonly devices: number; readonly share: number }

export interface Asking {
  readonly device: string;
  /** What the app chose to call it, such as the store. Never a person. */
  readonly label: string;
  readonly channel: string;
  readonly platform: string;
  readonly compatibility: string;
  /** The release in use, and its sequence: the one of the installer is not in the book. */
  readonly running: string;
  readonly sequence: number;
  readonly extra?: Extra;
}

export type Entry =
  | { readonly kind: "publish"; readonly at: number; readonly release: Release; readonly percent: number; readonly brake: Brake }
  | { readonly kind: "percent"; readonly at: number; readonly release: string; readonly percent: number }
  | { readonly kind: "pause"; readonly at: number; readonly release: string; readonly by: "person" | "brake" }
  | { readonly kind: "resume"; readonly at: number; readonly release: string }
  | { readonly kind: "cancel"; readonly at: number; readonly release: string }
  | { readonly kind: "ask"; readonly at: number; readonly asking: Asking }
  | { readonly kind: "events"; readonly at: number; readonly device: string; readonly events: readonly DeviceEvent[] };

export type State = "live" | "paused" | "braked" | "canceled";

/** A device in a release. The times are of the server; 0 is "never". */
export interface Passage {
  device: string;
  label: string;
  now: Step;
  since: number;
  offered: number;
  downloaded: number;
  opened: number;
  confirmed: number;
  failed: number;
  undone: number;
  canceled: number;
  failedAt: FailedAt | "";
  undoneBy: UndoneBy | "";
  code: number;
  bytes: number;
  whole: boolean;
}

export interface Health { opens: number; crashes: number; errors: number; stalls: number; openMs: number; memory: number }

export interface Count { readonly name: string; readonly devices: number }

/** How many devices ever reached each step, and where the trouble was. */
export interface Summary {
  readonly release: Release;
  readonly state: State;
  readonly percent: number;
  readonly offered: number;
  readonly downloaded: number;
  readonly opened: number;
  readonly confirmed: number;
  readonly failed: number;
  readonly undone: number;
  readonly canceled: number;
  /** Opened it and was not heard from again. */
  readonly silent: number;
  /** Devices whose last word is that they are in this release. */
  readonly using: number;
  readonly failures: readonly Count[];
  readonly undoings: readonly Count[];
  readonly health: Health;
}

interface Book { release: Release; state: State; percent: number; brake: Brake; passages: Map<string, Passage>; health: Health }
interface Device { label: string; last: number }

/** After this long in `opening`, a device counts as silent. */
export const SILENT_AFTER = 15 * 60_000;

/** A number from 0 to 99.99 that a device always has for a release: raising the percentage keeps those that were already in. */
export function lot(device: string, release: string): number {
  let hash = 0x811c9dc5;
  const text = release + "/" + device;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0;
  // FNV alone leaves neighbours together in the high bits.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) >>> 0;
  return ((hash ^ (hash >>> 16)) >>> 0) % 10_000 / 100;
}

function isSilent(one: Passage, now: number): boolean { return one.now === "opening" && now - one.since >= SILENT_AFTER; }

function counted(names: readonly string[]): Count[] {
  const devices = new Map<string, number>();
  for (const name of names) if (name !== "") devices.set(name, (devices.get(name) ?? 0) + 1);
  return [...devices].map(([name, many]): Count => ({ name, devices: many })).sort((a, b) => b.devices - a.devices || (a.name < b.name ? -1 : 1));
}

export class Ledger {
  private readonly books = new Map<string, Book>();
  private readonly devices = new Map<string, Device>();

  /** Throws when `write` would refuse the entry. */
  check(entry: Entry): void {
    if (entry.kind === "publish") {
      const { release } = entry;
      percentOf(entry.percent);
      if (this.books.has(release.id)) throw new Error("release " + release.id + " is already published");
      for (const other of this.books.values()) {
        if (other.release.channel === release.channel && other.release.platform === release.platform && other.release.sequence >= release.sequence) {
          throw new Error("release " + release.id + " has sequence " + release.sequence + ", and " + other.release.id + " already has " + other.release.sequence);
        }
      }
    } else if (entry.kind !== "ask" && entry.kind !== "events") {
      this.alive(entry.release);
      if (entry.kind === "percent") percentOf(entry.percent);
    }
  }

  /** Puts an entry in the book. What it refuses throws before anything changes. */
  write(entry: Entry): void {
    this.check(entry);
    if (entry.kind === "publish") {
      const { release } = entry;
      this.books.set(release.id, {
        release, state: "live", percent: percentOf(entry.percent), brake: entry.brake, passages: new Map<string, Passage>(),
        health: { opens: 0, crashes: 0, errors: 0, stalls: 0, openMs: 0, memory: 0 },
      });
    } else if (entry.kind === "percent") this.alive(entry.release).percent = percentOf(entry.percent);
    else if (entry.kind === "pause") this.alive(entry.release).state = entry.by === "brake" ? "braked" : "paused";
    else if (entry.kind === "resume") this.alive(entry.release).state = "live";
    else if (entry.kind === "cancel") this.alive(entry.release).state = "canceled";
    else if (entry.kind === "ask") this.ask(entry.asking, entry.at);
    else this.hear(entry.device, entry.events, entry.at);
  }

  /** The release that this device should go to, if any. */
  offerTo(asking: Asking): Release | undefined {
    const running = this.books.get(asking.running), left = running !== undefined && running.release.reversible && running.state === "canceled";
    let best: Release | undefined;
    for (const book of this.books.values()) {
      const { release } = book;
      if (release.channel !== asking.channel || release.platform !== asking.platform || release.compatibility !== asking.compatibility) continue;
      if (book.state !== "live" || release.id === asking.running || (!left && release.sequence <= asking.sequence)) continue;
      const passage = book.passages.get(asking.device);
      if (passage !== undefined && passage.undone > 0) continue;
      // Who already has it on the way does not lose it when the percentage goes down.
      if ((passage === undefined || passage.downloaded === 0) && lot(asking.device, release.id) >= book.percent) continue;
      if (best === undefined || release.sequence > best.sequence) best = release;
    }
    return best;
  }

  /** Whether writing this question would change the book. */
  isNews(asking: Asking): boolean {
    if ((this.devices.get(asking.device)?.label ?? "") !== asking.label) return true;
    const offer = this.offerTo(asking);
    return offer !== undefined && (this.books.get(offer.id)?.passages.get(asking.device)?.offered ?? 0) === 0;
  }

  isCanceled(release: string): boolean { return this.books.get(release)?.state === "canceled"; }

  /** The order of the last event heard from a device: it may forget those up to here. */
  lastOf(device: string): number { return this.devices.get(device)?.last ?? 0; }

  /** Releases that went past their brake. The server writes a `pause` for each. */
  toBrake(now: number): string[] {
    const found: string[] = [];
    for (const [id, book] of this.books) {
      if (book.state !== "live") continue;
      let good = 0, bad = 0;
      for (const one of book.passages.values()) {
        if (isSilent(one, now) || (one.undone > 0 && one.undoneBy !== "canceled" && one.undoneBy !== "asked")) bad++;
        // The person's network says nothing about the release.
        else if (one.now === "failed" && one.failedAt !== "network") bad++;
        else if (one.confirmed > 0) good++;
      }
      if (good + bad >= book.brake.devices && bad > (good + bad) * book.brake.share) found.push(id);
    }
    return found;
  }

  releases(now: number): Summary[] {
    return [...this.books.values()].map((book) => this.summed(book, now)).sort((a, b) => b.release.sequence - a.release.sequence);
  }

  summary(release: string, now: number): Summary { return this.summed(this.book(release), now); }

  /** Each device in a release, those in trouble first, then the latest. */
  devicesOf(release: string, now: number): Passage[] {
    const rank = (one: Passage): number => one.undone > 0 || one.now === "failed" || isSilent(one, now) ? 0 : 1;
    return [...this.book(release).passages.values()].map((one): Passage => ({ ...one }))
      .sort((a, b) => rank(a) - rank(b) || b.since - a.since || (a.device < b.device ? -1 : 1));
  }

  private summed(book: Book, now: number): Summary {
    const all = [...book.passages.values()], many = (test: (one: Passage) => boolean): number => all.filter(test).length;
    return {
      release: book.release, state: book.state, percent: book.percent,
      offered: many((one) => one.offered > 0), downloaded: many((one) => one.downloaded > 0), opened: many((one) => one.opened > 0),
      confirmed: many((one) => one.confirmed > 0), failed: many((one) => one.failed > 0), undone: many((one) => one.undone > 0),
      canceled: many((one) => one.canceled > 0), silent: many((one) => isSilent(one, now)), using: many((one) => one.now === "confirmed"),
      failures: counted(all.map((one) => one.failedAt)), undoings: counted(all.map((one) => one.undoneBy)), health: { ...book.health },
    };
  }

  private book(id: string): Book {
    const found = this.books.get(id);
    if (found === undefined) throw new Error("there is no release " + id);
    return found;
  }

  private alive(id: string): Book {
    const found = this.book(id);
    if (found.state === "canceled") throw new Error("release " + id + " was canceled, and that has no way back: publish another");
    return found;
  }

  private device(id: string): Device {
    const found = this.devices.get(id);
    if (found !== undefined) return found;
    const made: Device = { label: "", last: 0 };
    this.devices.set(id, made);
    return made;
  }

  private entered(book: Book, device: string, at: number): Passage {
    const found = book.passages.get(device);
    if (found !== undefined) return found;
    const made: Passage = {
      device, label: this.device(device).label, now: "offered", since: at, offered: 0, downloaded: 0, opened: 0, confirmed: 0, failed: 0, undone: 0,
      canceled: 0, failedAt: "", undoneBy: "", code: 0, bytes: 0, whole: false,
    };
    book.passages.set(device, made);
    return made;
  }

  private ask(asking: Asking, at: number): void {
    const device = this.device(asking.device);
    if (asking.label !== device.label) {
      device.label = asking.label;
      for (const book of this.books.values()) {
        const passage = book.passages.get(asking.device);
        if (passage !== undefined) passage.label = asking.label;
      }
    }
    const offer = this.offerTo(asking);
    if (offer === undefined) return;
    const passage = this.entered(this.book(offer.id), asking.device, at);
    if (passage.offered === 0) passage.offered = at;
  }

  private hear(id: string, events: readonly DeviceEvent[], at: number): void {
    const device = this.device(id);
    for (const event of [...events].sort((a, b) => a.order - b.order)) {
      if (event.order <= device.last) continue;
      device.last = event.order;
      // Of the installer, or of a book that was started again: there is nowhere to put it.
      const book = this.books.get(event.release);
      if (book === undefined) continue;
      if (event.kind === "health") addHealth(book.health, event);
      else move(this.entered(book, id, at), event, at);
    }
  }
}

function percentOf(value: number): number {
  if (!(value >= 0 && value <= 100)) throw new Error("the percentage goes from 0 to 100, and this is " + value);
  return value;
}

function addHealth(total: Health, one: HealthEvent): void {
  total.opens += one.opens;
  total.crashes += one.crashes;
  total.errors += one.errors;
  total.stalls += one.stalls;
  total.openMs = Math.max(total.openMs, one.openMs);
  total.memory = Math.max(total.memory, one.memory);
}

function move(passage: Passage, event: StepEvent, at: number): void {
  passage.now = event.step;
  passage.since = at;
  if (event.code !== undefined) passage.code = event.code;
  if (event.step === "offered") passage.offered = at;
  else if (event.step === "ready") {
    passage.downloaded = at;
    passage.bytes = event.bytes ?? 0;
    passage.whole = event.whole ?? false;
  } else if (event.step === "opening") passage.opened = at;
  else if (event.step === "confirmed") passage.confirmed = at;
  else if (event.step === "canceled") passage.canceled = at;
  else if (event.step === "failed") {
    passage.failed = at;
    passage.failedAt = event.failedAt ?? "install";
  } else if (event.step === "undone") {
    passage.undone = at;
    passage.undoneBy = event.undoneBy ?? "crashed-opening";
  }
}
