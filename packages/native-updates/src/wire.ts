// What travels and what stays on the disk, as text. Each kind is read by its own type: a text with another shape is an error, never a value with holes.
import { JSON } from "native:json";
import type { Asking, Brake, Entry } from "./ledger.ts";
import { kindOf, type Signed } from "./orders.ts";
import { type Events, joined, more, split } from "./state-text.ts";
import type { DeviceEvent, Extra } from "./steps.ts";

/** What a device sends: who it is, and what waits in it. */
export interface Hello { readonly asking: Asking; readonly events: readonly DeviceEvent[]; readonly extra?: Extra }
export interface Answer {
  /** Up to where the events of this device were heard. */
  readonly last: number;
  readonly offer: Signed | null;
  readonly cancels: readonly Signed[];
  readonly extra?: Extra;
}

interface HelloText extends Events { readonly asking: Asking; readonly extra?: Extra }
interface EventsText extends Events { readonly kind: "events"; readonly at: number; readonly device: string }
export function writeHello(hello: Hello): string { return JSON.stringify({ asking: hello.asking, ...split(hello.events), ...more(hello.extra) }); }
export function readHello(text: string): Hello {
  const read = JSON.parse<HelloText>(text);
  return { asking: read.asking, events: joined(read), ...more(read.extra) };
}
export function writeAnswer(answer: Answer): string { return JSON.stringify(answer); }
export function readAnswer(text: string): Answer { return JSON.parse<Answer>(text); }

/** A line of the file of the server. The orders go with their signature: the file is not to be trusted either. */
export type Line =
  | { readonly kind: "entry"; readonly entry: Exclude<Entry, { kind: "publish" | "cancel" }> }
  | { readonly kind: "publish"; readonly at: number; readonly signed: Signed; readonly percent: number; readonly brake: Brake }
  | { readonly kind: "cancel"; readonly at: number; readonly signed: Signed };

export function writeLine(line: Line): string {
  if (line.kind !== "entry") return JSON.stringify(line);
  const { entry } = line;
  return entry.kind === "events" ? JSON.stringify({ kind: "events", at: entry.at, device: entry.device, ...split(entry.events) }) : JSON.stringify(entry);
}

export function readLine(text: string): Line {
  const kind = kindOf(text);
  if (kind === "publish") return JSON.parse<Extract<Line, { kind: "publish" }>>(text);
  if (kind === "cancel") return JSON.parse<Extract<Line, { kind: "cancel" }>>(text);
  if (kind === "events") {
    const read = JSON.parse<EventsText>(text);
    return { kind: "entry", entry: { kind, at: read.at, device: read.device, events: joined(read) } };
  }
  if (kind === "ask") return { kind: "entry", entry: JSON.parse<Extract<Entry, { kind: "ask" }>>(text) };
  if (kind === "pause") return { kind: "entry", entry: JSON.parse<Extract<Entry, { kind: "pause" }>>(text) };
  if (kind === "resume") return { kind: "entry", entry: JSON.parse<Extract<Entry, { kind: "resume" }>>(text) };
  if (kind === "percent") return { kind: "entry", entry: JSON.parse<Extract<Entry, { kind: "percent" }>>(text) };
  throw new Error("a line of kind " + kind + " is not known");
}
