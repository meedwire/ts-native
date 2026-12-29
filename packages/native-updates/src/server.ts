// The side of who publishes. It answers texts: any HTTP server can carry them, and whoever keeps the lines in a file starts again from where it stopped.
import { Map } from "native:map";
import { type Asking, type Brake, type Entry, Ledger } from "./ledger.ts";
import { checked, type Signed, type VersionFile } from "./orders.ts";
import { type Answer, type Hello, type Line, readLine, writeLine } from "./wire.ts";

/** Of one request: a device keeps 200. */
const MOST_EVENTS = 400, MOST_CANCELS = 50;

export class UpdateServer {
  readonly ledger = new Ledger();
  private readonly publishing = new Map<string, Signed>();
  private readonly canceling = new Map<string, Signed>();

  /**
   * `keep` writes a line for good before it returns: what was not kept did not happen. `before` are the lines it kept.
   * One that cannot be read stops the start: it may be a cancellation, and without it a version that went wrong would be offered again.
   * (A line cut by the power was never answered, and whoever keeps the file drops it: it has no end of line.)
   */
  constructor(private readonly publicKey: string, private readonly keep: (line: string) => void, before: readonly string[] = []) {
    for (const [at, line] of before.entries()) {
      try {
        const read = readLine(line);
        this.apply(read, this.entryOf(read));
      } catch (error) {
        throw new Error("line " + (at + 1) + " of what the server kept is not right: " + (error instanceof Error ? error.message : String(error)));
      }
    }
  }

  publish(signed: Signed, percent: number, brake: Brake, at: number): void {
    this.write({ kind: "publish", at, signed, percent, brake });
  }

  /** There is no way back: a device that heard it never uses that version again. */
  cancel(signed: Signed, at: number): void {
    this.write({ kind: "cancel", at, signed });
  }

  pause(release: string, at: number): void { this.enter({ kind: "pause", at, release, by: "person" }); }
  resume(release: string, at: number): void { this.enter({ kind: "resume", at, release }); }
  percent(release: string, percent: number, at: number): void { this.enter({ kind: "percent", at, release, percent }); }

  hello(hello: Hello, at: number): Answer {
    const { asking } = hello;
    if (hello.events.length > MOST_EVENTS) throw new Error("too many events at once");
    if (hello.events.some((event) => event.order > this.ledger.lastOf(asking.device))) this.enter({ kind: "events", at, device: asking.device, events: hello.events });
    this.brake(at);
    const offer = this.ledger.offerTo(asking);
    if (this.ledger.isNews(asking)) this.enter({ kind: "ask", at, asking });
    return {
      last: this.ledger.lastOf(asking.device),
      offer: offer === undefined ? null : this.publishing.get(offer.id) ?? null,
      cancels: this.cancelsFor(asking),
    };
  }

  /** Call it from time to time too: silence sends no request. */
  brake(at: number): string[] {
    const found = this.ledger.toBrake(at);
    for (const release of found) this.enter({ kind: "pause", at, release, by: "brake" });
    return found;
  }

  /** What the version is made of, for who makes the difference to the next one. */
  filesOf(release: string): readonly VersionFile[] {
    const signed = this.publishing.get(release), order = signed === undefined ? null : checked(signed, this.publicKey);
    return order !== null && order.kind === "publish" ? order.files : [];
  }

  private cancelsFor(asking: Asking): Signed[] {
    const found: Signed[] = [];
    for (const { release, state } of this.ledger.releases(0)) {
      const signed = this.canceling.get(release.id);
      if (state === "canceled" && signed !== undefined && release.channel === asking.channel && release.platform === asking.platform) found.push(signed);
      if (found.length === MOST_CANCELS) break;
    }
    return found;
  }

  private enter(entry: Extract<Line, { kind: "entry" }>["entry"]): void { this.write({ kind: "entry", entry }); }
  private write(line: Line): void {
    // Refused before it is kept: a line of the file is always one that was accepted.
    const entry = this.entryOf(line);
    this.ledger.check(entry);
    this.keep(writeLine(line));
    this.apply(line, entry);
  }
  private apply(line: Line, entry: Entry): void {
    this.ledger.write(entry);
    if (line.kind === "publish" && entry.kind === "publish") this.publishing.set(entry.release.id, line.signed);
    if (line.kind === "cancel" && entry.kind === "cancel") this.canceling.set(entry.release, line.signed);
  }
  /** What the line says to the book, with the signature checked. */
  private entryOf(line: Line): Entry {
    if (line.kind === "entry") return line.entry;
    const order = checked(line.signed, this.publicKey);
    if (line.kind === "publish") {
      if (order === null || order.kind !== "publish") throw new Error("this is not a version signed with the key of this server");
      return { kind: "publish", at: line.at, release: order.release, percent: line.percent, brake: line.brake };
    }
    if (order === null || order.kind !== "cancel") throw new Error("this is not a cancellation signed with the key of this server");
    return { kind: "cancel", at: line.at, release: order.release };
  }
}
