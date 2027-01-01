// `BroadcastChannel` as the browser has it: what one channel posts, every other one of its name gets, in this process and in the other processes of the app.
import "native:string";
import { JSON, jsonReader, type JsonReader } from "native:json";
import { setTimeout } from "native:timers";
import { link } from "./channel-link.ts";

interface ChannelEvents<T> { message: MessageEvent<T>; messageerror: MessageEvent<null> }
type Handler<T, E> = ((this: BroadcastChannel<T>, event: E) => unknown) | null;

/** What the list below needs of a channel, whatever its messages are. */
interface Open { readonly key: string; hears(): boolean; receive(text: string): void }
interface Hearer { readonly type: string; readonly listener: EventListenerOrEventListenerObject; readonly capture: boolean; readonly once: boolean }

/** In the order in which they were made: the one in which they get a message. */
let open: readonly Open[] = [];

function toAll(key: string, text: string, from?: Open): void {
  // A task for each, also when the message is of this process: who posts goes on first, and what one does with it is seen by the next.
  for (const one of open) if (one !== from && one.key === key) setTimeout((): void => { one.receive(text); }, 0);
}
// Only who listens has to be found by the other processes, and keeps the program open.
function hearOthers(): void { link.hear(open.some((one) => one.hears()) ? toAll : undefined); }

/** What fits in every system: a message is a word between two parts of an app, and a large thing goes in a file. */
const LONGEST = 16 * 1024 * 1024;
function textOf(message: unknown): string {
  let text: unknown, why = "it has no form in JSON";
  try { text = JSON.stringify(message); } catch (error) { if (error instanceof Error) why = error.message; }
  if (typeof text === "string" && text.length > LONGEST) why = "it has more than 16 million characters";
  else if (typeof text === "string") return text;
  throw new DOMException("The message could not be cloned: " + why, "DataCloneError");
}

/**
 * A message goes as JSON, copied when it is posted. `T` is what this channel reads: a message of another form, as one that an older version of the app
 * sent, is a `messageerror`. The compiler puts the reader of `T` where `new BroadcastChannel<Pairing>("pairing")` leaves it out.
 */
export class BroadcastChannel<T = unknown> extends EventTarget {
  readonly name: string;
  readonly #open: Open;
  #closed = false;
  #hearers: readonly Hearer[] = [];
  #onmessage: Handler<T, MessageEvent<T>> = null;
  #onmessageerror: Handler<T, MessageEvent<null>> = null;
  // A handler keeps the place that it had in the line when it was first set, as in the browser.
  readonly #message = (event: MessageEvent<T>): void => { this.#onmessage?.call(this, event); };
  readonly #messageerror = (event: MessageEvent<null>): void => { this.#onmessageerror?.call(this, event); };

  constructor(name: string, read?: JsonReader<T>) {
    super();
    this.name = name;
    const reader = jsonReader(read);
    // The name in JSON has neither a zero nor half of a pair in it, which C and UTF-8 would not keep.
    this.#open = { key: JSON.stringify(name), hears: (): boolean => this.#hearers.length > 0, receive: (text: string): void => { this.#receive(text, reader); } };
    open = [...open, this.#open];
  }

  postMessage(message: T): void {
    if (this.#closed) throw new DOMException("The channel \"" + this.name + "\" is closed", "InvalidStateError");
    const text = textOf(message);
    link.tellOthers(this.#open.key, text);
    toAll(this.#open.key, text, this.#open);
  }

  /** What was on its way to this channel is not given to it. */
  close(): void {
    this.#closed = true;
    open = open.filter((one) => one !== this.#open);
    hearOthers();
  }

  get onmessage(): Handler<T, MessageEvent<T>> { return this.#onmessage; }
  set onmessage(handler: Handler<T, MessageEvent<T>>) {
    this.#onmessage = handler;
    if (handler === null) this.removeEventListener("message", this.#message); else this.addEventListener("message", this.#message);
  }
  get onmessageerror(): Handler<T, MessageEvent<null>> { return this.#onmessageerror; }
  set onmessageerror(handler: Handler<T, MessageEvent<null>>) {
    this.#onmessageerror = handler;
    if (handler === null) this.removeEventListener("messageerror", this.#messageerror); else this.addEventListener("messageerror", this.#messageerror);
  }

  addEventListener<K extends keyof ChannelEvents<T>>(type: K, listener: (this: BroadcastChannel<T>, event: ChannelEvents<T>[K]) => unknown, options?: AddEventListenerOptions | boolean): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean): void {
    super.addEventListener(type, listener, options);
    const { capture = false, once = false, signal } = typeof options === "object" ? options : { capture: options };
    if (this.#closed || listener === null || signal?.aborted === true || this.#hearers.some((one) => one.type === type && one.listener === listener && one.capture === capture)) return;
    this.#hearers = [...this.#hearers, { type, listener, capture, once }];
    signal?.addEventListener("abort", (): void => { this.#forget(type, listener, capture); }, { once: true });
    hearOthers();
  }

  removeEventListener<K extends keyof ChannelEvents<T>>(type: K, listener: (this: BroadcastChannel<T>, event: ChannelEvents<T>[K]) => unknown, options?: EventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean): void {
    super.removeEventListener(type, listener, options);
    this.#forget(type, listener, typeof options === "object" ? options.capture ?? false : options ?? false);
  }

  #forget(type: string, listener: EventListenerOrEventListenerObject | null, capture: boolean): void {
    this.#hearers = this.#hearers.filter((one) => one.type !== type || one.listener !== listener || one.capture !== capture);
    hearOthers();
  }

  #receive(text: string, read: JsonReader<T>): void {
    if (this.#closed) return;
    let event: Event;
    try { event = new MessageEvent<T>("message", { data: read(text) }); } catch { event = new MessageEvent<null>("messageerror", { data: null }); }
    this.dispatchEvent(event);
    if (!this.#hearers.some((one) => one.once && one.type === event.type)) return;
    this.#hearers = this.#hearers.filter((one) => !one.once || one.type !== event.type);
    hearOthers();
  }
}
