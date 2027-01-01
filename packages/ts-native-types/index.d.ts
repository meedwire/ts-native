/// <reference path="./string-bytes.d.ts" />
/**
 * Native module declarations.
 * Extensible native:* modules - compiled to assembly, no JS runtime.
 */

interface Array<T> {
  /** ECMAScript permits splice() with no arguments; it returns an empty array. */
  splice(): T[];
}

interface String {
  /** Whether no half of a surrogate pair is without the other one (ES2024). */
  isWellFormed(): boolean;
}

interface ObjectConstructor {
  /** An empty dictionary without a prototype. An object that inherits from another one is a class (`class … extends`). */
  create<T extends object = Record<string, unknown>>(prototype: null): T;
  /** Something to compare: with `Object.prototype`, `null`, `C.prototype` or the prototype of another value. */
  getPrototypeOf(value: unknown): object | null;
  /** Only what keeps the type true: `null` or `Object.prototype` on a plain object, and the class that the object already has. */
  setPrototypeOf<T>(value: T, prototype: object | null): T;
  /** The items by the key that `keyOf` gives for each, in the order of the items (ES2024). A key that no item gave is absent. */
  groupBy<K extends PropertyKey, T>(items: Iterable<T>, keyOf: (item: T, index: number) => K): Partial<Record<K, T[]>>;
}

declare namespace Intl {
  interface DateTimeFormat {
    format(date?: import("native:date").Date | number): string;
    formatToParts(date?: import("native:date").Date | number): DateTimeFormatPart[];
  }
}

interface PromiseWithResolvers<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

interface PromiseConstructor {
  /** A promise and the two functions that settle it (ES2024). */
  withResolvers<T>(): PromiseWithResolvers<T>;
}

/** A deep copy: cycles and shared references stay. Functions, symbols, classes, errors, typed arrays and regular expressions are refused when compiling. */
declare function structuredClone<T>(value: T): T;
/** Node's global: runs `callback` from the microtask queue, after the current synchronous code (with promise reactions). */
declare function queueMicrotask(callback: () => void): void;

/** Node's EventTarget/Event globals (lib/internal/event_target.js). */
interface EventListenerObject {
  handleEvent(event: Event): void;
}
type EventListenerOrEventListenerObject = ((event: Event) => void) | EventListenerObject;
interface EventInit {
  bubbles?: boolean;
  cancelable?: boolean;
  composed?: boolean;
}
interface CustomEventInit<T = unknown> extends EventInit {
  detail?: T;
}
interface EventListenerOptions {
  capture?: boolean;
}
interface AddEventListenerOptions extends EventListenerOptions {
  once?: boolean;
  passive?: boolean;
  signal?: AbortSignal;
}
declare class Event {
  constructor(type: string, options?: EventInit);
  static readonly NONE: 0;
  static readonly CAPTURING_PHASE: 1;
  static readonly AT_TARGET: 2;
  static readonly BUBBLING_PHASE: 3;
  get type(): string;
  get target(): EventTarget | null;
  get currentTarget(): EventTarget | null;
  get srcElement(): EventTarget | null;
  get bubbles(): boolean;
  get cancelable(): boolean;
  get composed(): boolean;
  get defaultPrevented(): boolean;
  get eventPhase(): number;
  get isTrusted(): boolean;
  get timeStamp(): number;
  get cancelBubble(): boolean;
  set cancelBubble(value: boolean);
  get returnValue(): boolean;
  set returnValue(value: boolean);
  composedPath(): EventTarget[];
  initEvent(type: string, bubbles?: boolean, cancelable?: boolean): void;
  preventDefault(): void;
  stopImmediatePropagation(): void;
  stopPropagation(): void;
}
declare class CustomEvent<T = unknown> extends Event {
  constructor(type: string, options?: CustomEventInit<T>);
  get detail(): T;
}
declare class EventTarget {
  constructor();
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean): void;
  dispatchEvent(event: Event): boolean;
}
/** Node's DOMException: an Error whose `code` is the legacy code of its name. */
declare class DOMException extends Error {
  constructor(message?: string, options?: string | { name?: string; cause?: unknown });
  readonly code: number;
}
/** Node's AbortSignal (an EventTarget): made by AbortController or the statics, never with `new`. */
declare class AbortSignal extends EventTarget {
  private constructor();
  get aborted(): boolean;
  get reason(): unknown;
  get onabort(): ((this: AbortSignal, event: Event) => unknown) | null;
  set onabort(value: ((this: AbortSignal, event: Event) => unknown) | null);
  throwIfAborted(): void;
  static abort(reason?: unknown): AbortSignal;
  static timeout(milliseconds: number): AbortSignal;
  static any(signals: AbortSignal[]): AbortSignal;
}
declare class AbortController {
  constructor();
  get signal(): AbortSignal;
  abort(reason?: unknown): void;
}

/** Node's encoding globals (lib/internal/encoding.js): utf-8, utf-16le and windows-1252 (latin1, ascii...). */
declare class TextEncoder {
  constructor();
  get encoding(): string;
  encode(input?: string): Uint8Array;
  encodeInto(src: string, dest: Uint8Array): { read: number; written: number };
}
interface TextDecoderOptions {
  fatal?: boolean;
  ignoreBOM?: boolean;
}
interface TextDecodeOptions {
  stream?: boolean;
}
declare class TextDecoder {
  constructor(encoding?: string, options?: TextDecoderOptions);
  get encoding(): string;
  get fatal(): boolean;
  get ignoreBOM(): boolean;
  decode(input?: ArrayBuffer | ArrayBufferView, options?: TextDecodeOptions): string;
}

interface MessageEventInit<T = unknown> extends EventInit {
  data?: T;
  origin?: string;
  lastEventId?: string;
}
declare class MessageEvent<T = unknown> extends Event {
  constructor(type: string, options?: MessageEventInit<T>);
  get data(): T;
  get origin(): string;
  get lastEventId(): string;
}
interface CloseEventInit extends EventInit {
  wasClean?: boolean;
  code?: number;
  reason?: string;
}
declare class CloseEvent extends Event {
  constructor(type: string, options?: CloseEventInit);
  get wasClean(): boolean;
  get code(): number;
  get reason(): string;
}

/** What a WebSocket gives: a text, or bytes as `binaryType` says ("blob" unless it is set). */
type WebSocketData = string | ArrayBuffer | Blob;
interface WebSocketEventMap {
  open: Event;
  message: MessageEvent<WebSocketData>;
  error: Event;
  close: CloseEvent;
}
/** What goes with the handshake, as in Node and Bun. The names that make the handshake itself are left out of `headers`. */
interface WebSocketInit {
  protocols?: string | string[];
  headers?: HeadersInit;
}
/** WHATWG WebSocket: the certificate of a `wss:` server is always checked. */
declare class WebSocket extends EventTarget {
  constructor(url: string | URL, protocols?: string | string[] | WebSocketInit);
  static readonly CONNECTING: 0;
  static readonly OPEN: 1;
  static readonly CLOSING: 2;
  static readonly CLOSED: 3;
  get CONNECTING(): 0;
  get OPEN(): 1;
  get CLOSING(): 2;
  get CLOSED(): 3;
  get url(): string;
  get readyState(): 0 | 1 | 2 | 3;
  /** Bytes of messages that did not leave yet. */
  get bufferedAmount(): number;
  get protocol(): string;
  get extensions(): string;
  get binaryType(): "blob" | "arraybuffer";
  set binaryType(value: "blob" | "arraybuffer");
  get onopen(): ((this: WebSocket, event: Event) => unknown) | null;
  set onopen(value: ((this: WebSocket, event: Event) => unknown) | null);
  get onmessage(): ((this: WebSocket, event: MessageEvent<WebSocketData>) => unknown) | null;
  set onmessage(value: ((this: WebSocket, event: MessageEvent<WebSocketData>) => unknown) | null);
  get onerror(): ((this: WebSocket, event: Event) => unknown) | null;
  set onerror(value: ((this: WebSocket, event: Event) => unknown) | null);
  get onclose(): ((this: WebSocket, event: CloseEvent) => unknown) | null;
  set onclose(value: ((this: WebSocket, event: CloseEvent) => unknown) | null);
  addEventListener<K extends keyof WebSocketEventMap>(type: K, listener: (this: WebSocket, event: WebSocketEventMap[K]) => unknown, options?: AddEventListenerOptions | boolean): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean): void;
  removeEventListener<K extends keyof WebSocketEventMap>(type: K, listener: (this: WebSocket, event: WebSocketEventMap[K]) => unknown, options?: EventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean): void;
  send(data: string | ArrayBuffer | ArrayBufferView | Blob): void;
  close(code?: number, reason?: string): void;
}

interface EventSourceInit {
  withCredentials?: boolean;
}
interface EventSourceEventMap {
  open: Event;
  message: MessageEvent<string>;
  error: Event;
}
/** Server-sent events of the HTML standard: it connects again by itself until close(). */
declare class EventSource extends EventTarget {
  constructor(url: string | URL, options?: EventSourceInit);
  static readonly CONNECTING: 0;
  static readonly OPEN: 1;
  static readonly CLOSED: 2;
  get CONNECTING(): 0;
  get OPEN(): 1;
  get CLOSED(): 2;
  get url(): string;
  get withCredentials(): boolean;
  get readyState(): 0 | 1 | 2;
  get onopen(): ((this: EventSource, event: Event) => unknown) | null;
  set onopen(value: ((this: EventSource, event: Event) => unknown) | null);
  get onmessage(): ((this: EventSource, event: MessageEvent<string>) => unknown) | null;
  set onmessage(value: ((this: EventSource, event: MessageEvent<string>) => unknown) | null);
  get onerror(): ((this: EventSource, event: Event) => unknown) | null;
  set onerror(value: ((this: EventSource, event: Event) => unknown) | null);
  addEventListener<K extends keyof EventSourceEventMap>(type: K, listener: (this: EventSource, event: EventSourceEventMap[K]) => unknown, options?: AddEventListenerOptions | boolean): void;
  /** An event the server named. */
  addEventListener(type: string, listener: (this: EventSource, event: MessageEvent<string>) => unknown, options?: AddEventListenerOptions | boolean): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: ((this: EventSource, event: MessageEvent<string>) => unknown) | EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean): void;
  close(): void;
}

/** WHATWG URL: the class of native:url as a global. Its components are read-only here (no setters yet). */
declare class URLSearchParams {
  constructor(init?: string | Record<string, string> | string[][] | URLSearchParams);
  readonly size: number;
  append(name: string, value: string): void;
  delete(name: string, value?: string): void;
  get(name: string): string | null;
  getAll(name: string): string[];
  has(name: string, value?: string): boolean;
  set(name: string, value: string): void;
  sort(): void;
  forEach(callback: (value: string, name: string, params: URLSearchParams) => void): void;
  keys(): string[];
  values(): string[];
  entries(): string[][];
  toString(): string;
  [Symbol.iterator](): ArrayIterator<string[]>;
}
declare class URL {
  constructor(input: string | URL, base?: string | URL);
  static canParse(input: string | URL, base?: string | URL): boolean;
  readonly href: string;
  readonly origin: string;
  readonly protocol: string;
  readonly username: string;
  readonly password: string;
  readonly host: string;
  readonly hostname: string;
  readonly port: string;
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly searchParams: URLSearchParams;
  toString(): string;
  toJSON(): string;
}

/**
 * The Fetch standard (documentation/reference/WEB_NETWORK.md). What only a page
 * has (mode, cache, referrer, integrity...) is not declared.
 */
type HeadersInit = Headers | string[][] | Record<string, string>;
declare class Headers {
  constructor(init?: HeadersInit);
  append(name: string, value: string): void;
  delete(name: string): void;
  get(name: string): string | null;
  getSetCookie(): string[];
  has(name: string): boolean;
  set(name: string, value: string): void;
  forEach(callback: (value: string, name: string, headers: Headers) => void): void;
  /** Arrays, not iterator objects. */
  entries(): [string, string][];
  keys(): string[];
  values(): string[];
  [Symbol.iterator](): ArrayIterator<[string, string]>;
}
/**
 * The Streams standard's ReadableStream with its default reader. `for await`
 * walks its chunks. No BYOB reader, WritableStream, TransformStream or pipes.
 */
type ReadableStreamReadResult<T> = { done: false; value: T } | { done: true; value: undefined };
interface ReadableStreamDefaultController<R> {
  get desiredSize(): number | null;
  enqueue(chunk: R): void;
  close(): void;
  error(reason?: unknown): void;
}
interface UnderlyingDefaultSource<R> {
  start?: (controller: ReadableStreamDefaultController<R>) => void | Promise<void>;
  pull?: (controller: ReadableStreamDefaultController<R>) => void | Promise<void>;
  cancel?: (reason: unknown) => void | Promise<void>;
}
interface QueuingStrategy<R> {
  highWaterMark?: number;
  size?: (chunk: R) => number;
}
interface ReadableStreamIteratorOptions {
  preventCancel?: boolean;
}
interface ReadableStreamAsyncIterator<R> {
  next(): Promise<ReadableStreamReadResult<R>>;
  return(value?: unknown): Promise<ReadableStreamReadResult<R>>;
}
declare class ReadableStream<R> {
  constructor(source?: UnderlyingDefaultSource<R>, strategy?: QueuingStrategy<R>);
  get locked(): boolean;
  getReader(): ReadableStreamDefaultReader<R>;
  cancel(reason?: unknown): Promise<void>;
  tee(): [ReadableStream<R>, ReadableStream<R>];
  values(options?: ReadableStreamIteratorOptions): ReadableStreamAsyncIterator<R>;
  [Symbol.asyncIterator](): AsyncIterableIterator<R>;
}
declare class ReadableStreamDefaultReader<R> {
  constructor(stream: ReadableStream<R>);
  get closed(): Promise<undefined>;
  read(): Promise<ReadableStreamReadResult<R>>;
  cancel(reason?: unknown): Promise<void>;
  releaseLock(): void;
}

/** The File API's. A part that is not bytes is its text in UTF-8. */
type BlobPart = string | ArrayBuffer | ArrayBufferView | Blob;
interface BlobPropertyBag {
  type?: string;
}
interface FilePropertyBag extends BlobPropertyBag {
  lastModified?: number;
}
declare class Blob {
  constructor(parts?: BlobPart[], options?: BlobPropertyBag);
  get size(): number;
  get type(): string;
  slice(start?: number, end?: number, type?: string): Blob;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  bytes(): Promise<Uint8Array>;
  stream(): ReadableStream<Uint8Array>;
}
declare class File extends Blob {
  constructor(parts: BlobPart[], name: string, options?: FilePropertyBag);
  get name(): string;
  get lastModified(): number;
}
type FormDataEntryValue = File | string;
declare class FormData {
  constructor();
  append(name: string, value: string): void;
  append(name: string, value: Blob, filename?: string): void;
  delete(name: string): void;
  get(name: string): FormDataEntryValue | null;
  getAll(name: string): FormDataEntryValue[];
  has(name: string): boolean;
  set(name: string, value: string): void;
  set(name: string, value: Blob, filename?: string): void;
  forEach(callback: (value: FormDataEntryValue, name: string, form: FormData) => void): void;
  /** Arrays, not iterator objects. */
  entries(): [string, FormDataEntryValue][];
  keys(): string[];
  values(): FormDataEntryValue[];
  [Symbol.iterator](): ArrayIterator<[string, FormDataEntryValue]>;
}
type BodyInit = string | ArrayBuffer | ArrayBufferView | URLSearchParams | Blob | FormData | ReadableStream<Uint8Array>;
type RequestRedirect = "follow" | "error" | "manual";
/**
 * Whether a request uses the program's cookies: sends the ones for its address
 * and keeps the ones of the answer. A program has no origin, so every address
 * is another one: only "include" uses them.
 */
type RequestCredentials = "omit" | "same-origin" | "include";
interface RequestInit {
  method?: string;
  headers?: HeadersInit;
  body?: BodyInit | null;
  /** Required with a ReadableStream body, which is gathered in memory before it goes. */
  duplex?: "half";
  redirect?: RequestRedirect;
  credentials?: RequestCredentials;
  signal?: AbortSignal | null;
}
declare class Request {
  constructor(input: string | URL | Request, init?: RequestInit);
  get method(): string;
  get url(): string;
  get headers(): Headers;
  get redirect(): RequestRedirect;
  get credentials(): RequestCredentials;
  get signal(): AbortSignal;
  get body(): ReadableStream<Uint8Array> | null;
  get bodyUsed(): boolean;
  clone(): Request;
  text(): Promise<string>;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
  bytes(): Promise<Uint8Array>;
  blob(): Promise<Blob>;
  formData(): Promise<FormData>;
}
interface ResponseInit {
  status?: number;
  statusText?: string;
  headers?: HeadersInit;
}
type ResponseType = "basic" | "default" | "error";
declare class Response {
  constructor(body?: BodyInit | null, init?: ResponseInit);
  static error(): Response;
  static json(data: unknown, init?: ResponseInit): Response;
  static redirect(url: string | URL, status?: number): Response;
  get type(): ResponseType;
  get url(): string;
  get redirected(): boolean;
  get status(): number;
  get ok(): boolean;
  get statusText(): string;
  get headers(): Headers;
  get body(): ReadableStream<Uint8Array> | null;
  get bodyUsed(): boolean;
  clone(): Response;
  text(): Promise<string>;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
  bytes(): Promise<Uint8Array>;
  blob(): Promise<Blob>;
  formData(): Promise<FormData>;
}
declare function fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;

type CookieSameSite = "strict" | "lax" | "none";
interface CookieListItem {
  name: string;
  value: string;
  /** null: only of the very host that set it. */
  domain: string | null;
  path: string;
  /** Milliseconds since 1970; null: lives as long as the program. */
  expires: number | null;
  secure: boolean;
  sameSite: CookieSameSite;
  httpOnly: boolean;
}
interface CookieStoreGetOptions {
  /** Whose cookies: a program has no address of its own. */
  url: string | URL;
  name?: string;
}
interface CookieInit {
  url: string | URL;
  name: string;
  value: string;
  domain?: string | null;
  path?: string;
  expires?: number | null;
  sameSite?: CookieSameSite;
  httpOnly?: boolean;
}
interface CookieStoreDeleteOptions {
  url: string | URL;
  name: string;
  domain?: string | null;
  path?: string;
}
/**
 * The Cookie Store API over the program's cookies, the ones `credentials: "include"`
 * uses. They live in memory: save() and restore() are for a program that keeps them.
 */
interface CookieStore {
  get(options: CookieStoreGetOptions): Promise<CookieListItem | null>;
  getAll(options: CookieStoreGetOptions): Promise<CookieListItem[]>;
  set(options: CookieInit): Promise<void>;
  delete(options: CookieStoreDeleteOptions): Promise<void>;
  /** Forgets every cookie of every address. */
  clear(): void;
  /** The cookies as text: the ones with a date to end and, with `session`, the others too. It is a secret, as they are. */
  save(options?: { session?: boolean }): string;
  restore(text: string): void;
}
declare const cookieStore: CookieStore;

declare module "native:*" {
  export {};
}

declare module "native:objects" {
  /** Returns an object for runtime for...in iteration. Keys known at runtime. */
  export function getObject(): Record<string, number>;
}

declare module "native:console" {
  export const console: {
    log(...args: unknown[]): void;
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
    debug(...args: unknown[]): void;
    trace(...args: unknown[]): void;
    dir(item?: unknown, options?: unknown): void;
    dirxml(...args: unknown[]): void;
    table(tabularData?: unknown, properties?: string[]): void;
    count(label?: string): void;
    countReset(label?: string): void;
    group(...args: unknown[]): void;
    groupCollapsed(...args: unknown[]): void;
    groupEnd(): void;
    time(label?: string): void;
    timeLog(label?: string, ...args: unknown[]): void;
    timeEnd(label?: string): void;
    timeStamp(label?: string): void;
    profile(label?: string): void;
    profileEnd(label?: string): void;
    assert(condition?: boolean, ...args: unknown[]): void;
    clear(): void;
    /** @deprecated Alias para error(). Use console.error(). */
    exception(...args: unknown[]): void;
  };
}

declare module "native:test" {
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: () => void): void;
  export function expect(value: unknown): {
    toBe(expected: unknown): void;
  };
}

declare module "native:performance" {
  export interface PerformanceEntry {
    name: string;
    entryType: string;
    startTime: number;
    duration: number;
  }

  export const performance: {
    now(): number;
    timeOrigin: number;
    mark(name: string): void;
    measure(name: string, startMark?: string, endMark?: string): void;
    clearMarks(name?: string): void;
    clearMeasures(name?: string): void;
    getEntries(): PerformanceEntry[];
    getEntriesByType(entryType: string): PerformanceEntry[];
    getEntriesByName(name: string, entryType?: string): PerformanceEntry[];
  };

  export function PerformanceObserver(
    callback: (list: {
      getEntries(): PerformanceEntry[];
      getEntriesByType(entryType: string): PerformanceEntry[];
      getEntriesByName(name: string, entryType?: string): PerformanceEntry[];
    }, observer: unknown) => void,
  ): {
    observe(options?: unknown): void;
    disconnect(): void;
    takeRecords(): PerformanceEntry[];
  };
}

declare module "native:map" {
  /** What a walk over a Map gives: `for (const [key, value] of map)`. */
  export type NativeMapEntry<K, V> = [K, V];

  export type NativeMapStep<T> =
    | { done: false; value: T }
    | { done: true; value: undefined };

  export interface NativeMapIterator<T> {
    next(): NativeMapStep<T>;
    [Symbol.iterator](): NativeMapIterator<T>;
  }

  export class Map<K, V> {
    /** The items by the key that `keyOf` gives for each, in the order in which the keys came (ES2024). */
    static groupBy<K, T>(items: Iterable<T>, keyOf: (item: T, index: number) => K): Map<K, T[]>;
    /** From another Map, an entries iterator, or an array of [key, value] pairs. */
    constructor(iterable?: Map<K, V> | NativeMapIterator<NativeMapEntry<K, V>> | readonly (readonly [K, V])[] | null);
    readonly size: number;
    set(key: K, value: V): Map<K, V>;
    get(key: K): V | undefined;
    has(key: K): boolean;
    delete(key: K): boolean;
    clear(): void;
    keys(): NativeMapIterator<K>;
    values(): NativeMapIterator<V>;
    entries(): NativeMapIterator<NativeMapEntry<K, V>>;
    [Symbol.iterator](): NativeMapIterator<NativeMapEntry<K, V>>;
    forEach(callback: (value: V, key: K, map: Map<K, V>) => void): void;
  }
}

declare module "native:set" {
  export type NativeSetEntry<T> = [T, T];

  export type NativeSetStep<T> =
    | { done: false; value: T }
    | { done: true; value: undefined };

  export interface NativeSetIterator<T> {
    next(): NativeSetStep<T>;
    [Symbol.iterator](): NativeSetIterator<T>;
  }

  export class Set<T> {
    /** From another Set, a Set iterator, an array or a string's characters (any length). */
    constructor(iterable?: Set<T> | NativeSetIterator<T> | readonly T[] | (T extends string ? string : never) | null);
    readonly size: number;
    add(value: T): Set<T>;
    has(value: T): boolean;
    delete(value: T): boolean;
    clear(): void;
    keys(): NativeSetIterator<T>;
    values(): NativeSetIterator<T>;
    entries(): NativeSetIterator<NativeSetEntry<T>>;
    [Symbol.iterator](): NativeSetIterator<T>;
    forEach(callback: (value: T, key: T, set: Set<T>) => void): void;
    /** ES2025 set methods; the argument is another Set. */
    union<U>(other: Set<U>): Set<T | U>;
    intersection<U>(other: Set<U>): Set<T & U>;
    difference<U>(other: Set<U>): Set<T>;
    symmetricDifference<U>(other: Set<U>): Set<T | U>;
    isSubsetOf(other: Set<unknown>): boolean;
    isSupersetOf(other: Set<unknown>): boolean;
    isDisjointFrom(other: Set<unknown>): boolean;
  }
}

declare module "native:time" {
  export function nowMs(): number;
  export function parse(text: unknown): number;
  export function fromPartsUTC(
    year: number,
    month: number,
    day: number,
    hours: number,
    minutes: number,
    seconds: number,
    milliseconds: number,
  ): number;
  export function fromPartsLocal(
    year: number,
    month: number,
    day: number,
    hours: number,
    minutes: number,
    seconds: number,
    milliseconds: number,
  ): number;
  export function getPartUTC(ms: number, part: number): number;
  export function getPartLocal(ms: number, part: number): number;
  export function timezoneOffset(ms: number): number;
  export function localOffsetSeconds(ms: number): number;
  export function formatIso(ms: number): string;
  export function formatUtc(ms: number): string;
  export function formatLocal(ms: number): string;
  export function formatDate(ms: number): string;
  export function formatTime(ms: number): string;
  export function formatLocale(ms: number): string;
  export function formatLocaleDate(ms: number): string;
  export function formatLocaleTime(ms: number): string;
  export function nan(): number;
}

declare module "native:timers/promises" {
  export interface TimerOptions {
    /** An AbortSignal: aborting rejects with AbortError and cancels the timer. */
    signal?: AbortSignal;
    /** false: the timer does not keep the process alive. */
    ref?: boolean;
  }
  export function setTimeout<T = void>(delay?: number, value?: T, options?: TimerOptions): Promise<T>;
  export function setImmediate<T = void>(value?: T, options?: TimerOptions): Promise<T>;
  export const scheduler: {
    wait(delay: number, options?: TimerOptions): Promise<void>;
    yield(): Promise<void>;
  };
  const timersPromises: {
    setTimeout: typeof setTimeout;
    setImmediate: typeof setImmediate;
    scheduler: typeof scheduler;
  };
  export default timersPromises;
}

declare module "native:timers" {
  // Interface, not a class: the runtime builds handles with a call-time factory
  // so that weaving native:timers adds zero module-init allocations (a class
  // declaration would allocate its metadata inside `main`, which runs from
  // `.init_array` on shared Android builds before the GC is serviceable).
  // Handles are structural — never `new NativeTimeout(...)`/`instanceof`.
  export interface NativeTimeout {
    readonly id: number;
    refresh(): NativeTimeout;
    /** The timer still fires but no longer keeps the native:process loop alive. */
    unref(): NativeTimeout;
    ref(): NativeTimeout;
    hasRef(): boolean;
    close(): void;
    cancel(): void;
    valueOf(): number;
  }

  /** Extra arguments reach the callback, as in Node. */
  export function setTimeout<A extends unknown[]>(callback: (...args: A) => void, delayMs?: number, ...args: A): NativeTimeout;
  export function clearTimeout(timer: NativeTimeout | number): void;
  export function setInterval<A extends unknown[]>(callback: (...args: A) => void, delayMs?: number, ...args: A): NativeTimeout;
  export function clearInterval(timer: NativeTimeout | number): void;

  /** Handle of `setImmediate`: the callback runs in the check phase of the native:process loop. */
  export interface Immediate {
    ref(): Immediate;
    unref(): Immediate;
    hasRef(): boolean;
  }
  export function setImmediate(callback: (...args: never[]) => void, ...args: unknown[]): Immediate;
  export function clearImmediate(immediate: Immediate | undefined): void;
}

declare module "native:process" {
  import { Readable } from "native:stream";
  /**
   * process.stdin (Node's getStdin): a net.Socket over a pipe, a socket or a
   * terminal (isTTY), an fs.ReadStream over a file; nothing is read until asked.
   */
  export interface ProcessReadStream extends Readable {
    readonly fd: 0;
    isTTY?: boolean;
  }

  /** Environment variables at startup; a missing name reads undefined. */
  export interface ProcessEnv {
    [name: string]: string | undefined;
  }

  /** process.stdout/stderr: enough of a Writable for `readable.pipe()` (a pipe never ends them). */
  export interface ProcessWriteStream {
    readonly fd: number;
    readonly writable: boolean;
    write(chunk: string | Uint8Array, callback?: () => void): boolean;
    write(chunk: string | Uint8Array, encoding: string, callback?: () => void): boolean;
    end(chunk?: string | Uint8Array | (() => void), callback?: () => void): this;
    on(event: string, listener: (...args: never[]) => void): this;
    addListener(event: string, listener: (...args: never[]) => void): this;
    once(event: string, listener: (...args: never[]) => void): this;
    prependListener(event: string, listener: (...args: never[]) => void): this;
    removeListener(event: string, listener: (...args: never[]) => void): this;
    off(event: string, listener: (...args: never[]) => void): this;
    emit(event: string, ...args: unknown[]): boolean;
    listenerCount(event: string): number;
  }

  export interface CpuUsage {
    user: number;
    system: number;
  }

  /** The system does not fill all of them: Linux leaves the sizes, the swaps, the messages and the signals in 0. */
  export interface ResourceUsage {
    userCPUTime: number;
    systemCPUTime: number;
    maxRSS: number;
    sharedMemorySize: number;
    unsharedDataSize: number;
    unsharedStackSize: number;
    minorPageFault: number;
    majorPageFault: number;
    swappedOut: number;
    fsRead: number;
    fsWrite: number;
    ipcSent: number;
    ipcReceived: number;
    signalsCount: number;
    voluntaryContextSwitches: number;
    involuntaryContextSwitches: number;
  }

  /** A signal a program can listen to; without a listener the system does what it always does with it. macOS and Linux. */
  export type Signal =
    | "SIGHUP" | "SIGINT" | "SIGQUIT" | "SIGTERM" | "SIGUSR1" | "SIGUSR2" | "SIGPIPE" | "SIGALRM" | "SIGCHLD" | "SIGCONT"
    | "SIGTSTP" | "SIGTTIN" | "SIGTTOU" | "SIGURG" | "SIGXCPU" | "SIGXFSZ" | "SIGVTALRM" | "SIGPROF" | "SIGWINCH" | "SIGIO";
  /** A signal a program can send with `process.kill`: nobody can listen to the ones that `Signal` does not have. */
  export type SentSignal = Signal | "SIGKILL" | "SIGSTOP" | "SIGABRT" | "SIGTRAP" | "SIGBUS" | "SIGFPE" | "SIGILL" | "SIGSEGV" | "SIGSYS";

  /** Node's `process` for executables; the event loop runs after the top-level code. */
  export interface Process {
    readonly platform: string;
    readonly arch: string;
    /** `[execPath, script, ...arguments]`: a native program is its own script. */
    argv: string[];
    execArgv: string[];
    execPath: string;
    readonly pid: number;
    env: ProcessEnv;
    exitCode: number | undefined;
    /** Made on the first read (the runtime's getter, as Node's lazy getStdin). */
    get stdin(): ProcessReadStream;
    readonly stdout: ProcessWriteStream;
    readonly stderr: ProcessWriteStream;
    /** The program as invoked. */
    argv0: string;
    readonly release: { name: string };
    /** The Node API ts-native follows ("v22.22.2"). */
    readonly version: string;
    /** `node`, and `openssl`: the OpenSSL its TLS mirrors in errors and codes (none is linked). */
    readonly versions: { readonly node: string; readonly openssl: string; readonly [name: string]: string | undefined };
    /** Node 22's flags, true to what ts-native has (inspector and require_module false). */
    readonly features: {
      readonly inspector: boolean; readonly debug: boolean; readonly uv: boolean; readonly ipv6: boolean;
      readonly tls_alpn: boolean; readonly tls_sni: boolean; readonly tls_ocsp: boolean; readonly tls: boolean;
      readonly openssl_is_boringssl: boolean; readonly cached_builtins: boolean; readonly require_module: boolean;
      readonly typescript: string;
    };
    readonly config: {
      readonly target_defaults: {
        readonly cflags: string[];
        readonly default_configuration: string;
        readonly defines: string[];
        readonly include_dirs: string[];
        readonly libraries: string[];
      };
      readonly variables: {
        readonly host_arch: string;
        readonly target_arch: string;
        readonly node_shared: boolean;
        readonly node_shared_openssl: boolean;
        readonly node_use_openssl: boolean;
        readonly openssl_is_fips: boolean;
      };
    };
    noDeprecation?: boolean;
    throwDeprecation?: boolean;
    traceDeprecation?: boolean;
    traceProcessWarnings?: boolean;
    /** Node's emitWarning: 'warning' on the next tick; the default listener writes "(node:PID) [CODE] Name: message" to stderr. */
    emitWarning(warning: string | Error, type?: string, code?: string, ctor?: (...args: never[]) => unknown): void;
    emitWarning(warning: string | Error, options?: { type?: string; code?: string; detail?: string; ctor?: (...args: never[]) => unknown }): void;
    on(event: "warning", listener: (warning: Error) => void): this;
    /** A promise that failed and that nothing handled by the end of its turn. With a listener, the program goes on. */
    on(event: "unhandledRejection", listener: (reason: unknown, promise: Promise<unknown>) => void): this;
    on(event: "exit" | "beforeExit", listener: (code: number) => void): this;
    /** A signal: it no longer ends the program, and the listener decides. Listening does not keep the program alive. */
    on(event: Signal, listener: (signal: Signal, number: number) => void): this;
    on(event: string, listener: (...args: never[]) => void): this;
    addListener(event: "exit" | "beforeExit", listener: (code: number) => void): this;
    addListener(event: Signal, listener: (signal: Signal, number: number) => void): this;
    addListener(event: string, listener: (...args: never[]) => void): this;
    prependListener(event: "exit" | "beforeExit", listener: (code: number) => void): this;
    prependListener(event: Signal, listener: (signal: Signal, number: number) => void): this;
    prependListener(event: string, listener: (...args: never[]) => void): this;
    once(event: "exit" | "beforeExit", listener: (code: number) => void): this;
    once(event: Signal, listener: (signal: Signal, number: number) => void): this;
    once(event: string, listener: (...args: never[]) => void): this;
    off(event: string, listener: (...args: never[]) => void): this;
    removeListener(event: string, listener: (...args: never[]) => void): this;
    removeAllListeners(event?: string): this;
    emit(event: string, ...args: unknown[]): boolean;
    listenerCount(event: string): number;
    nextTick(callback: (...args: never[]) => void, ...args: unknown[]): void;
    cwd(): string;
    /** chdir(2); on failure Node's error: `CODE: text, chdir 'cwd' -> 'directory'`. */
    chdir(directory: string): void;
    /**
     * Sends a signal to a process (`SIGTERM` when it is not said); 0 sends none and only asks whether the process exists.
     * When the system refuses it throws Node's error: `kill ESRCH` with no such process, `kill EPERM` with no right to it. macOS and Linux.
     */
    kill(pid: number, signal?: SentSignal | number): true;
    /** Node's raw exit: ends the process at once, without the 'exit' event. */
    reallyExit(code?: number): never;
    /** In a forked child (native:child_process): sends a message to the parent over the IPC channel. */
    send?(message: unknown, sendHandle?: unknown, options?: unknown, callback?: (error: Error | null) => void): boolean;
    /** In a forked child: closes the IPC channel. */
    disconnect?(): void;
    /** In a forked child: whether the IPC channel is open. */
    connected?: boolean;
    channel?: { ref(): void; unref(): void } | null;
    /** Seconds since the process started. */
    uptime(): number;
    /** The process that started this one; it changes when that one ends. macOS and Linux. */
    get ppid(): number;
    /** The time of processor the process used, in microseconds; given an earlier reading, what it used since. macOS and Linux. */
    cpuUsage(previous?: CpuUsage): CpuUsage;
    /** What the process used of the system (getrusage(2)): times in microseconds, `maxRSS` in kilobytes. macOS and Linux. */
    resourceUsage(): ResourceUsage;
    /** The real user id of the process (getuid(2)). Not implemented on Android yet. */
    getuid(): number;
    /** The real group id of the process (getgid(2)). Not implemented on Android yet. */
    getgid(): number;
    /**
     * Node's hrtime: `[seconds, nanoseconds]` of a monotonic clock whose origin is arbitrary; given an earlier
     * reading, the elapsed time since it. There is no `hrtime.bigint()`: ts-native has no bigint.
     */
    hrtime(time?: readonly [number, number]): [number, number];
    /**
     * Memory held by the process. Only `rss` (resident set size, in bytes, from the kernel; macOS and Linux):
     * `heapTotal`, `heapUsed`, `external` and `arrayBuffers` are not offered because the allocator keeps no live
     * counters to back them. Not implemented on Android yet.
     */
    memoryUsage(): { rss: number };
    exit(code?: number): never;
  }

  export const process: Process;
  export default process;
}

declare module "native:assert" {
  /** Node's `assert`: `assert(value)` is `assert.ok(value)`. */
  function assert(value: unknown, message?: string | Error): asserts value;
  namespace assert {
    class AssertionError {
      constructor(options: { message?: string; actual?: unknown; expected?: unknown; operator?: string });
      name: string;
      message: string;
      code: "ERR_ASSERTION";
      actual: unknown;
      expected: unknown;
      operator: string;
      generatedMessage: boolean;
    }
    /** A RegExp (tested against String(thrown)), a validation function (true passes) or an object every key of which the thrown value must match. */
    type AssertPredicate = RegExp | ((thrown: unknown) => boolean) | object;
    function ok(value: unknown, message?: string | Error): asserts value;
    function equal(actual: unknown, expected: unknown, message?: string | Error): void;
    function notEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    function strictEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
    function notStrictEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    function deepEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    function notDeepEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    function deepStrictEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
    function notDeepStrictEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    function throws(block: () => unknown, message?: string): void;
    function throws(block: () => unknown, error: AssertPredicate, message?: string): void;
    function doesNotThrow(block: () => unknown, message?: string): void;
    function rejects(block: (() => Promise<unknown>) | Promise<unknown>, message?: string): Promise<void>;
    function rejects(block: (() => Promise<unknown>) | Promise<unknown>, error: AssertPredicate, message?: string): Promise<void>;
    function doesNotReject(block: (() => Promise<unknown>) | Promise<unknown>, message?: string): Promise<void>;
    function ifError(value: unknown): void;
    function fail(message?: string | Error): never;
    function match(value: string, regexp: RegExp, message?: string | Error): void;
    function doesNotMatch(value: string, regexp: RegExp, message?: string | Error): void;
    const strict: typeof assert;
  }
  export const strict: typeof assert;
  export const AssertionError: typeof assert.AssertionError;
  export const ok: typeof assert.ok;
  export const equal: typeof assert.equal;
  export const notEqual: typeof assert.notEqual;
  export const strictEqual: typeof assert.strictEqual;
  export const notStrictEqual: typeof assert.notStrictEqual;
  export const deepEqual: typeof assert.deepEqual;
  export const notDeepEqual: typeof assert.notDeepEqual;
  export const deepStrictEqual: typeof assert.deepStrictEqual;
  export const notDeepStrictEqual: typeof assert.notDeepStrictEqual;
  export const throws: typeof assert.throws;
  export const doesNotThrow: typeof assert.doesNotThrow;
  export const rejects: typeof assert.rejects;
  export const doesNotReject: typeof assert.doesNotReject;
  export const ifError: typeof assert.ifError;
  export const fail: typeof assert.fail;
  export const match: typeof assert.match;
  export const doesNotMatch: typeof assert.doesNotMatch;
  export default assert;
}

declare module "native:http" {
  import { EventEmitter } from "native:events";
  import type { Buffer, BufferEncoding } from "native:buffer";
  import type { AddressInfo, ErrnoException, LookupFunction } from "native:net";
  import { Server as NetServer } from "native:net";
  import type { URL, Url } from "native:url";
  import { Duplex, Readable, Stream } from "native:stream";
  import type { StreamCallback } from "native:stream";

  // Members declared `get` are getters in the runtime and plain ones are
  // fields: the lowering reads a getter through its accessor, so the two must
  // agree (packages/ts-native-compiler/src/features/http/runtime).

  export type OutgoingHttpHeader = string | number | readonly (string | number)[];
  export interface OutgoingHttpHeaders {
    [name: string]: OutgoingHttpHeader | undefined;
  }
  export interface IncomingHttpHeaders {
    [name: string]: string | string[] | undefined;
    accept?: string;
    "accept-encoding"?: string;
    "accept-language"?: string;
    authorization?: string;
    "cache-control"?: string;
    connection?: string;
    "content-encoding"?: string;
    "content-length"?: string;
    "content-type"?: string;
    cookie?: string;
    date?: string;
    expect?: string;
    host?: string;
    "keep-alive"?: string;
    location?: string;
    origin?: string;
    "set-cookie"?: string[];
    te?: string;
    trailer?: string;
    "transfer-encoding"?: string;
    upgrade?: string;
    "user-agent"?: string;
    via?: string;
  }

  /** The TCP connection under a request or response: a native:net Socket. */
  export type Socket = import("native:net").Socket;

  /** A request the server could not parse ('clientError'). */
  export interface HttpParserError extends ErrnoException {
    bytesParsed?: number;
    rawPacket?: Buffer;
    reason?: string;
  }

  /** A 1xx response before the final one ('information'). */
  export interface InformationEvent {
    statusCode: number;
    statusMessage: string;
    httpVersion: string;
    httpVersionMajor: number;
    httpVersionMinor: number;
    headers: IncomingHttpHeaders;
    rawHeaders: string[];
  }

  export class IncomingMessage extends Readable {
    /** The body was dumped (read and discarded) because nobody consumed it. */
    _dumped: boolean;
    constructor(socket?: Socket | null);
    /** A client response's request (Node's res.req); null on the server side. */
    req: ClientRequest | null;
    aborted: boolean;
    httpVersion: string;
    httpVersionMajor: number;
    httpVersionMinor: number;
    complete: boolean;
    /** Node's accessor for `socket` (setting it sets `socket`). */
    get connection(): Socket;
    set connection(value: Socket);
    socket: Socket;
    headers: IncomingHttpHeaders;
    get headersDistinct(): Record<string, string[]>;
    rawHeaders: string[];
    trailers: Record<string, string | undefined>;
    get trailersDistinct(): Record<string, string[]>;
    rawTrailers: string[];
    joinDuplicateHeaders: boolean;
    upgrade: boolean | null;
    method?: string;
    url?: string;
    statusCode?: number;
    statusMessage?: string;
    /** The callback is a 'timeout' listener; the server emits it with the socket. */
    setTimeout(msecs: number, callback?: (socket: Socket) => void): this;
    destroy(error?: Error | null): this;
    on(event: "data", listener: (this: IncomingMessage, chunk: Buffer) => void): this;
    on(event: "end" | "close" | "aborted" | "readable" | "pause" | "resume" | "timeout", listener: (this: IncomingMessage) => void): this;
    on(event: "error", listener: (this: IncomingMessage, error: ErrnoException) => void): this;
    on(event: string, listener: (...args: never[]) => void): this;
    once(event: "data", listener: (this: IncomingMessage, chunk: Buffer) => void): this;
    once(event: "end" | "close" | "aborted" | "readable" | "pause" | "resume" | "timeout", listener: (this: IncomingMessage) => void): this;
    once(event: "error", listener: (this: IncomingMessage, error: ErrnoException) => void): this;
    once(event: string, listener: (...args: never[]) => void): this;
  }

  export class OutgoingMessage extends Stream {
    /** Node's internal write of a chunk after the head (the head goes out with the first one). */
    _send(data: string | Uint8Array, encoding?: BufferEncoding | null, callback?: StreamCallback | null): boolean;
    /** Node's internal raw write to the socket; the callback may take the encoding's place. */
    _writeRaw(data: string | Uint8Array, encoding?: BufferEncoding | null | StreamCallback, callback?: StreamCallback | null): boolean;
    constructor();
    writable: boolean;
    destroyed: boolean;
    chunkedEncoding: boolean;
    shouldKeepAlive: boolean;
    useChunkedEncodingByDefault: boolean;
    sendDate: boolean;
    strictContentLength: boolean;
    finished: boolean;
    socket: Socket | null;
    outputData: { data: unknown; encoding: string | null; callback: unknown }[];
    outputSize: number;
    _header: string | null;
    _headerSent: boolean;
    _last: boolean;
    _hasBody: boolean;
    _contentLength: number | null;
    get writableFinished(): boolean;
    get writableObjectMode(): boolean;
    get writableLength(): number;
    get writableHighWaterMark(): number;
    get writableCorked(): number;
    get writableEnded(): boolean;
    get writableNeedDrain(): boolean;
    get errored(): unknown;
    get closed(): boolean;
    get connection(): Socket | null;
    set connection(value: Socket | null);
    get headersSent(): boolean;
    /** The callback is a 'timeout' listener (a ServerResponse passes it the socket). */
    setTimeout(msecs: number, callback?: () => void): this;
    setHeader(name: string, value: OutgoingHttpHeader): this;
    appendHeader(name: string, value: OutgoingHttpHeader): this;
    getHeader(name: string): OutgoingHttpHeader | undefined;
    getHeaders(): OutgoingHttpHeaders;
    getHeaderNames(): string[];
    getRawHeaderNames(): string[];
    hasHeader(name: string): boolean;
    removeHeader(name: string): void;
    addTrailers(headers: OutgoingHttpHeaders | ReadonlyArray<[string, string]>): void;
    flushHeaders(): void;
    write(chunk: string | Uint8Array, callback?: StreamCallback): boolean;
    /** `"buffer"`: the encoding Node's streams give a Buffer chunk (ignored, as for any Buffer). */
    write(chunk: string | Uint8Array, encoding: BufferEncoding | "buffer", callback?: StreamCallback): boolean;
    end(callback?: StreamCallback): this;
    /** A null chunk is no data, as in Node. */
    end(chunk: string | Uint8Array | null, callback?: StreamCallback): this;
    end(chunk: string | Uint8Array | null, encoding: BufferEncoding | "buffer", callback?: StreamCallback): this;
    cork(): void;
    uncork(): void;
    destroy(error?: Error): this;
    _implicitHeader(): void;
    on(event: "close" | "drain" | "finish" | "prefinish" | "timeout", listener: () => void): this;
    on(event: "error", listener: (error: Error) => void): this;
    on(event: "socket", listener: (socket: Socket) => void): this;
    on(event: string, listener: (...args: never[]) => void): this;
    once(event: "close" | "drain" | "finish" | "prefinish" | "timeout", listener: () => void): this;
    once(event: "error", listener: (error: Error) => void): this;
    once(event: "socket", listener: (socket: Socket) => void): this;
    once(event: string, listener: (...args: never[]) => void): this;
  }

  export class ServerResponse extends OutgoingMessage {
    constructor(req: IncomingMessage);
    statusCode: number;
    statusMessage: string;
    req: IncomingMessage;
    assignSocket(socket: Socket): void;
    detachSocket(socket: Socket): void;
    writeContinue(callback?: () => void): void;
    writeProcessing(callback?: () => void): void;
    writeEarlyHints(hints: Record<string, string | string[]>, callback?: () => void): void;
    writeHead(statusCode: number, statusMessage?: string, headers?: OutgoingHttpHeaders | OutgoingHttpHeader[]): this;
    writeHead(statusCode: number, headers?: OutgoingHttpHeaders | OutgoingHttpHeader[]): this;
    writeHeader(statusCode: number, statusMessage?: string, headers?: OutgoingHttpHeaders | OutgoingHttpHeader[]): this;
    writeHeader(statusCode: number, headers?: OutgoingHttpHeaders | OutgoingHttpHeader[]): this;
    /** The 'timeout' listener gets the socket, as in Node (`res.emit('timeout', socket)`). */
    setTimeout(msecs: number, callback?: (socket: Socket) => void): this;
  }

  export class ClientRequest extends OutgoingMessage {
    /** The 'timeout' listener the request put on its socket, null without one. */
    timeoutCb: (() => void) | null;
    /** The response parser while the request owns a socket, null once freed (Node's req.parser). */
    parser: unknown;
    constructor(url: string | URL | RequestOptions, callback?: (res: IncomingMessage) => void);
    constructor(url: string | URL, options: RequestOptions, callback?: (res: IncomingMessage) => void);
    aborted: boolean;
    host: string;
    protocol: string;
    reusedSocket: boolean;
    maxHeadersCount: number | null;
    method: string;
    path: string;
    agent: Agent | null;
    res: IncomingMessage | null;
    timeout: number | undefined;
    onSocket(socket: Socket): void;
    abort(): void;
    destroy(error?: Error): this;
    setTimeout(timeout: number, callback?: () => void): this;
    setNoDelay(noDelay?: boolean): void;
    setSocketKeepAlive(enable?: boolean, initialDelay?: number): void;
    clearTimeout(callback?: () => void): void;
    on(event: "response", listener: (this: ClientRequest, res: IncomingMessage) => void): this;
    on(event: "socket", listener: (this: ClientRequest, socket: Socket) => void): this;
    on(event: "error", listener: (this: ClientRequest, error: ErrnoException) => void): this;
    on(event: "finish" | "prefinish" | "close" | "abort" | "timeout" | "continue" | "drain", listener: (this: ClientRequest) => void): this;
    on(event: "upgrade" | "connect", listener: (this: ClientRequest, res: IncomingMessage, socket: Socket, head: Buffer) => void): this;
    on(event: "information", listener: (this: ClientRequest, info: InformationEvent) => void): this;
    on(event: string, listener: (...args: never[]) => void): this;
    once(event: "response", listener: (this: ClientRequest, res: IncomingMessage) => void): this;
    once(event: "socket", listener: (this: ClientRequest, socket: Socket) => void): this;
    once(event: "error", listener: (this: ClientRequest, error: ErrnoException) => void): this;
    once(event: "finish" | "prefinish" | "close" | "abort" | "timeout" | "continue" | "drain", listener: (this: ClientRequest) => void): this;
    once(event: "upgrade" | "connect", listener: (this: ClientRequest, res: IncomingMessage, socket: Socket, head: Buffer) => void): this;
    once(event: "information", listener: (this: ClientRequest, info: InformationEvent) => void): this;
    once(event: string, listener: (...args: never[]) => void): this;
  }

  export interface ListenOptions {
    port?: number;
    host?: string;
    backlog?: number;
    exclusive?: boolean;
    ipv6Only?: boolean;
    /** Other processes and servers listen on the same port too (SO_REUSEPORT). On macOS it works here; Node gives ENOTSUP there. */
    reusePort?: boolean;
  }

  /** With the IncomingMessage/ServerResponse classes of ServerOptions, the listener gets their instances (as in Node's types). */
  export type RequestListener<
    Request extends typeof IncomingMessage = typeof IncomingMessage,
    Response extends typeof ServerResponse = typeof ServerResponse,
  > = (this: Server, req: InstanceType<Request>, res: InstanceType<Response>) => void;

  export interface ServerOptions<
    Request extends typeof IncomingMessage = typeof IncomingMessage,
    Response extends typeof ServerResponse = typeof ServerResponse,
  > {
    IncomingMessage?: Request;
    ServerResponse?: Response;
    requestTimeout?: number;
    headersTimeout?: number;
    keepAliveTimeout?: number;
    /** Whether an Upgrade request becomes 'upgrade' (default: the server has an 'upgrade' listener). */
    shouldUpgradeCallback?: (this: Server, req: IncomingMessage) => boolean;
    keepAliveTimeoutBuffer?: number;
    connectionsCheckingInterval?: number;
    highWaterMark?: number;
    insecureHTTPParser?: boolean;
    joinDuplicateHeaders?: boolean;
    maxHeaderSize?: number;
    noDelay?: boolean;
    requireHostHeader?: boolean;
    keepAlive?: boolean;
    keepAliveInitialDelay?: number;
    uniqueHeaders?: Array<string | string[]>;
    rejectNonStandardBodyWrites?: boolean;
  }

  export class Server<
    Request extends typeof IncomingMessage = typeof IncomingMessage,
    Response extends typeof ServerResponse = typeof ServerResponse,
  > extends NetServer {
    constructor(requestListener?: RequestListener<Request, Response>);
    constructor(options: ServerOptions<Request, Response>, requestListener?: RequestListener<Request, Response>);
    constructor(requestListener: RequestListener<Request, Response>, ignored?: ServerOptions<Request, Response>);
    maxHeadersCount: number | null;
    /** 0 or null: no limit. */
    maxRequestsPerSocket: number | null;
    timeout: number;
    keepAliveTimeout: number;
    /** Added to keepAliveTimeout for the idle socket's own timeout (default 1000). */
    shouldUpgradeCallback: (this: Server, req: IncomingMessage) => boolean;
    keepAliveTimeoutBuffer: number;
    /** false: the server ends the socket when the client ends its side (Node's default). */
    httpAllowHalfOpen: boolean;
    headersTimeout: number;
    requestTimeout: number;
    requireHostHeader: boolean;
    // The listener runs with the http Server as `this` (the overloads of net.Server say net's).
    listen(port?: number, hostname?: string, backlog?: number, listeningListener?: (this: Server) => void): this;
    listen(port?: number, hostname?: string, listeningListener?: (this: Server) => void): this;
    listen(port?: number, listeningListener?: (this: Server) => void): this;
    listen(listeningListener?: (this: Server) => void): this;
    listen(options: ListenOptions, listeningListener?: (this: Server) => void): this;
    listen(path: string, backlog?: number, listeningListener?: (this: Server) => void): this;
    listen(path: string, listeningListener?: (this: Server) => void): this;
    closeIdleConnections(): void;
    closeAllConnections(): void;
    /** The callback is a 'timeout' listener: it receives the idle socket. */
    setTimeout(msecs?: number, callback?: (socket: Socket) => void): this;
    close(callback?: (error?: Error) => void): this;
    on(event: "request", listener: RequestListener): this;
    on(event: "connection", listener: (this: Server, socket: Socket) => void): this;
    on(event: "close" | "listening", listener: (this: Server) => void): this;
    on(event: "error", listener: (this: Server, error: ErrnoException) => void): this;
    on(event: "clientError", listener: (this: Server, error: HttpParserError, socket: Socket) => void): this;
    on(event: "upgrade" | "connect", listener: (this: Server, req: IncomingMessage, socket: Socket, head: Buffer) => void): this;
    on(event: "checkContinue" | "checkExpectation", listener: RequestListener): this;
    on(event: "dropRequest", listener: (this: Server, req: IncomingMessage, socket: Socket) => void): this;
    on(event: "timeout", listener: (this: Server, socket: Socket) => void): this;
    on(event: string | symbol, listener: (...args: never[]) => void): this;
    once(event: "request", listener: RequestListener): this;
    once(event: "connection", listener: (this: Server, socket: Socket) => void): this;
    once(event: "close" | "listening", listener: (this: Server) => void): this;
    once(event: "error", listener: (this: Server, error: ErrnoException) => void): this;
    once(event: "clientError", listener: (this: Server, error: HttpParserError, socket: Socket) => void): this;
    once(event: "upgrade" | "connect", listener: (this: Server, req: IncomingMessage, socket: Socket, head: Buffer) => void): this;
    once(event: "checkContinue" | "checkExpectation", listener: RequestListener): this;
    once(event: "dropRequest", listener: (this: Server, req: IncomingMessage, socket: Socket) => void): this;
    once(event: "timeout", listener: (this: Server, socket: Socket) => void): this;
    once(event: string | symbol, listener: (...args: never[]) => void): this;
  }

  export interface RequestOptions {
    /** Destroys the request with an AbortError when it aborts (KNOWN_ISSUES §201). */
    signal?: AbortSignal;
    _defaultAgent?: Agent;
    agent?: Agent | boolean | null;
    auth?: string | null;
    /** May return nothing and hand the socket to the callback instead (Node: `if (newSocket) oncreate(null, newSocket)`). */
    createConnection?: (options: RequestOptions, oncreate: (error: Error | null, socket?: Duplex) => void) => Duplex | null | undefined | void;
    defaultPort?: number | string;
    family?: number;
    /** getaddrinfo hints for the lookup (dns.ADDRCONFIG and the like). */
    hints?: number;
    /** Resolves the host instead of the system lookup (net.connect's `lookup`). */
    lookup?: LookupFunction;
    headers?: OutgoingHttpHeaders | readonly string[] | readonly (readonly [string, OutgoingHttpHeader])[];
    host?: string | null;
    hostname?: string | null;
    insecureHTTPParser?: boolean;
    localAddress?: string;
    localPort?: number;
    maxHeaderSize?: number;
    /** null or undefined is GET, as in Node. */
    method?: string | null;
    path?: string | null;
    port?: number | string | null;
    protocol?: string | null;
    setHost?: boolean;
    /** false: no Host, Connection, Content-Length or Transfer-Encoding added by the request itself. */
    setDefaultHeaders?: boolean;
    socketPath?: string;
    timeout?: number;
    uniqueHeaders?: Array<string | string[]>;
    joinDuplicateHeaders?: boolean;
  }

  export interface AgentOptions {
    keepAlive?: boolean;
    keepAliveMsecs?: number;
    maxSockets?: number;
    maxTotalSockets?: number;
    maxFreeSockets?: number;
    timeout?: number;
    scheduling?: "fifo" | "lifo";
    noDelay?: boolean;
    port?: number;
    host?: string;
    /** Milliseconds before the server's `Keep-Alive: timeout=` when a free socket stops being reused (1000). */
    agentKeepAliveTimeoutBuffer?: number;
  }

  export class Agent extends EventEmitter {
    constructor(options?: AgentOptions);
    static defaultMaxSockets: number;
    defaultPort: number;
    protocol: string;
    options: AgentOptions & { [key: string]: unknown };
    keepAlive: boolean;
    keepAliveMsecs: number;
    maxSockets: number;
    maxFreeSockets: number;
    maxTotalSockets: number;
    scheduling: string;
    totalSocketCount: number;
    agentKeepAliveTimeoutBuffer: number;
    sockets: { [name: string]: Socket[] | undefined };
    freeSockets: { [name: string]: Socket[] | undefined };
    requests: { [name: string]: ClientRequest[] | undefined };
    destroy(): void;
    /**
     * Node's is net.createConnection: options or a port, and it returns the
     * socket (a net.Socket here). A replacement may return any Duplex (a socket
     * made by hand), as Node allows. The `RequestOptions.createConnection` option
     * is the callback style: it may return nothing and call `oncreate` later.
     */
    createConnection(options: RequestOptions | number, callback?: (error: Error | null, socket: Socket) => void): Duplex;
    /** Node's internal: makes a socket for `req` and hands it to the callback (createConnection underneath). */
    createSocket(req: ClientRequest, options: RequestOptions, callback: (error: Error | null, socket?: Socket) => void): void;
    getName(options?: { host?: string | null; port?: number | string | null; localAddress?: string; family?: number; socketPath?: string }): string;
    keepSocketAlive(socket: Socket): boolean;
    reuseSocket(socket: Socket, request: ClientRequest): void;
    addRequest(request: ClientRequest, options: RequestOptions): void;
    /** Node's legacy form: host, port and localAddress as arguments (the runtime builds the options from them). */
    addRequest(request: ClientRequest, host: string, port?: number, localAddress?: string): void;
    removeSocket(socket: Socket, options: RequestOptions): void;
  }

  export const globalAgent: Agent;
  export const maxHeaderSize: number;
  export const METHODS: string[];
  export const STATUS_CODES: { [code: string]: string | undefined };
  export function createServer(requestListener?: RequestListener): Server;
  export function createServer<
    Request extends typeof IncomingMessage = typeof IncomingMessage,
    Response extends typeof ServerResponse = typeof ServerResponse,
  >(options: ServerOptions<Request, Response>, requestListener?: RequestListener<Request, Response>): Server;
  /** Node takes a function first as the listener and ignores what follows. */
  export function createServer(requestListener: RequestListener, ignored?: ServerOptions): Server;
  export function request(options: RequestOptions | string | URL | Url, callback?: (res: IncomingMessage) => void): ClientRequest;
  export function request(url: string | URL, options: RequestOptions, callback?: (res: IncomingMessage) => void): ClientRequest;
  export function get(options: RequestOptions | string | URL | Url, callback?: (res: IncomingMessage) => void): ClientRequest;
  export function get(url: string | URL, options: RequestOptions, callback?: (res: IncomingMessage) => void): ClientRequest;
  export function validateHeaderName(name: string, label?: string): void;
  export function validateHeaderValue(name: string, value: unknown): void;
  export function setMaxIdleHTTPParsers(max: number): void;

  const http: {
    METHODS: typeof METHODS;
    STATUS_CODES: typeof STATUS_CODES;
    createServer: typeof createServer;
    request: typeof request;
    get: typeof get;
    validateHeaderName: typeof validateHeaderName;
    validateHeaderValue: typeof validateHeaderValue;
    setMaxIdleHTTPParsers: typeof setMaxIdleHTTPParsers;
    globalAgent: Agent;
    maxHeaderSize: number;
    Agent: typeof Agent;
    Server: typeof Server;
    IncomingMessage: typeof IncomingMessage;
    OutgoingMessage: typeof OutgoingMessage;
    ServerResponse: typeof ServerResponse;
    ClientRequest: typeof ClientRequest;
  };
  /** The types of the module through the default import (`http.Server`), as in Node. */
  namespace http {
    type Server = import("native:http").Server;
    type IncomingMessage = import("native:http").IncomingMessage;
    type OutgoingMessage = import("native:http").OutgoingMessage;
    type ServerResponse = import("native:http").ServerResponse;
    type ClientRequest = import("native:http").ClientRequest;
    type Socket = import("native:http").Socket;
    type RequestOptions = import("native:http").RequestOptions;
    type ServerOptions = import("native:http").ServerOptions;
    type ListenOptions = import("native:http").ListenOptions;
    type RequestListener = import("native:http").RequestListener;
    type IncomingHttpHeaders = import("native:http").IncomingHttpHeaders;
    type OutgoingHttpHeaders = import("native:http").OutgoingHttpHeaders;
    type OutgoingHttpHeader = import("native:http").OutgoingHttpHeader;
    type Agent = import("native:http").Agent;
    type AgentOptions = import("native:http").AgentOptions;
    type InformationEvent = import("native:http").InformationEvent;
  }
  export default http;
}

declare module "native:https" {
  import * as http from "native:http";
  import type { Buffer } from "native:buffer";
  import type { ConnectionOptions, TlsOptions, TLSSocket } from "native:tls";
  import type { URL, Url } from "native:url";

  export type ServerOptions<
    Request extends typeof http.IncomingMessage = typeof http.IncomingMessage,
    Response extends typeof http.ServerResponse = typeof http.ServerResponse,
  > = http.ServerOptions<Request, Response> & TlsOptions;
  export type RequestOptions = http.RequestOptions & ConnectionOptions;
  export interface AgentOptions extends http.AgentOptions, ConnectionOptions {
    maxCachedSessions?: number;
    defaultPort?: number;
    protocol?: string;
  }

  /** http.Agent over tls.connect: port 443, 'https:', a pool key with the TLS options. */
  /** The pool key's inputs: http's (host, port, localAddress, family, socketPath) and the TLS options. */
  export interface AgentNameOptions {
    host?: string | null;
    port?: number | string | null;
    localAddress?: string;
    family?: number;
    socketPath?: string;
    ca?: unknown;
    cert?: unknown;
    clientCertEngine?: string;
    ciphers?: string;
    key?: unknown;
    pfx?: unknown;
    rejectUnauthorized?: boolean;
    servername?: string;
    minVersion?: string;
    maxVersion?: string;
    secureProtocol?: string;
    crl?: unknown;
    honorCipherOrder?: boolean;
    ecdhCurve?: string;
    dhparam?: unknown;
    secureOptions?: number;
    sessionIdContext?: string;
    sigalgs?: string;
    privateKeyIdentifier?: string;
    privateKeyEngine?: string;
  }

  export class Agent extends http.Agent {
    constructor(options?: AgentOptions);
    maxCachedSessions: number;
    createConnection(options: unknown, host?: unknown, extra?: unknown): TLSSocket;
    getName(options?: AgentNameOptions): string;
  }
  /** http.Server over TLS: HTTP is served on 'secureConnection' (ALPN 'http/1.1' by default). */
  export class Server<
    Request extends typeof http.IncomingMessage = typeof http.IncomingMessage,
    Response extends typeof http.ServerResponse = typeof http.ServerResponse,
  > extends http.Server<Request, Response> {
    /** The ALPN wire list of the server (default `http/1.1`); undefined when `ALPNCallback` chooses instead. */
    readonly ALPNProtocols?: Buffer;
    readonly ALPNCallback?: (arg: { servername: string; protocols: string[] }) => string | undefined;
    constructor(requestListener?: http.RequestListener<Request, Response>);
    constructor(options: ServerOptions<Request, Response>, requestListener?: http.RequestListener<Request, Response>);
  }

  export const globalAgent: Agent;
  export function createServer(requestListener?: http.RequestListener): Server;
  export function createServer<
    Request extends typeof http.IncomingMessage = typeof http.IncomingMessage,
    Response extends typeof http.ServerResponse = typeof http.ServerResponse,
  >(options: ServerOptions<Request, Response>, requestListener?: http.RequestListener<Request, Response>): Server;
  export function request(options: RequestOptions | string | URL | Url, callback?: (res: http.IncomingMessage) => void): http.ClientRequest;
  export function request(url: string | URL, options: RequestOptions, callback?: (res: http.IncomingMessage) => void): http.ClientRequest;
  export function get(options: RequestOptions | string | URL | Url, callback?: (res: http.IncomingMessage) => void): http.ClientRequest;
  export function get(url: string | URL, options: RequestOptions, callback?: (res: http.IncomingMessage) => void): http.ClientRequest;

  export const https: {
    Agent: typeof Agent;
    Server: typeof Server;
    createServer: typeof createServer;
    get: typeof get;
    globalAgent: Agent;
    request: typeof request;
  };

  export default https;
}

/**
 * native:http2 — Node's http2 (sessions, streams, servers, connect, settings,
 * constants, the compat request/response). Declarations after @types/node 22,
 * on the native:* modules; what the runtime implements as a getter is declared
 * as an accessor (a property would be read as a field).
 */
declare module "native:http2" {
    import { Buffer } from "native:buffer";
    import type { BufferEncoding } from "native:buffer";
    import { EventEmitter } from "native:events";
    import * as fs from "native:fs";
    import * as net from "native:net";
    import * as stream from "native:stream";
    import * as tls from "native:tls";
    import * as url from "native:url";
    type NonSharedBuffer = Buffer;
    import {
        IncomingHttpHeaders as Http1IncomingHttpHeaders,
        IncomingMessage,
        OutgoingHttpHeaders,
        ServerResponse,
    } from "native:http";
    export { OutgoingHttpHeaders } from "native:http";
    export interface IncomingHttpStatusHeader {
        ":status"?: number | undefined;
    }
    export interface IncomingHttpHeaders extends Http1IncomingHttpHeaders {
        ":path"?: string | undefined;
        ":method"?: string | undefined;
        ":authority"?: string | undefined;
        ":scheme"?: string | undefined;
        ":protocol"?: string | undefined;
    }
    // Http2Stream
    export interface StreamPriorityOptions {
        exclusive?: boolean | undefined;
        parent?: number | undefined;
        weight?: number | undefined;
        silent?: boolean | undefined;
    }
    export interface StreamState {
        localWindowSize?: number | undefined;
        state?: number | undefined;
        localClose?: number | undefined;
        remoteClose?: number | undefined;
        sumDependencyWeight?: number | undefined;
        weight?: number | undefined;
    }
    export interface ServerStreamResponseOptions {
        endStream?: boolean | undefined;
        waitForTrailers?: boolean | undefined;
    }
    export interface StatOptions {
        offset: number;
        length: number;
    }
    export interface ServerStreamFileResponseOptions {
        statCheck?:
            | ((stats: fs.Stats, headers: OutgoingHttpHeaders, statOptions: StatOptions) => void)
            | undefined;
        waitForTrailers?: boolean | undefined;
        offset?: number | undefined;
        length?: number | undefined;
    }
    export interface ServerStreamFileResponseOptionsWithError extends ServerStreamFileResponseOptions {
        onError?: ((err: net.ErrnoException) => void) | undefined;
    }
    export interface Http2Stream extends stream.Duplex {
        get aborted(): boolean;
        get bufferSize(): number;
        get closed(): boolean;
        readonly destroyed: boolean;
        get endAfterHeaders(): boolean;
        get id(): number | undefined;
        get pending(): boolean;
        get rstCode(): number;
        get sentHeaders(): OutgoingHttpHeaders;
        get sentInfoHeaders(): OutgoingHttpHeaders[] | undefined;
        get sentTrailers(): OutgoingHttpHeaders | undefined;
        get session(): Http2Session | undefined;
        get state(): StreamState;
        close(code?: number, callback?: () => void): void;
        priority(options: StreamPriorityOptions): void;
        setTimeout(msecs: number, callback?: () => void): void;
        sendTrailers(headers: OutgoingHttpHeaders): void;
        addListener(event: "aborted", listener: () => void): this;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        addListener(event: "drain", listener: () => void): this;
        addListener(event: "end", listener: () => void): this;
        addListener(event: "error", listener: (err: Error) => void): this;
        addListener(event: "finish", listener: () => void): this;
        addListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        addListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        addListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        addListener(event: "streamClosed", listener: (code: number) => void): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        addListener(event: "wantTrailers", listener: () => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(event: "aborted"): boolean;
        emit(event: "close"): boolean;
        emit(event: "data", chunk: NonSharedBuffer | string): boolean;
        emit(event: "drain"): boolean;
        emit(event: "end"): boolean;
        emit(event: "error", err: Error): boolean;
        emit(event: "finish"): boolean;
        emit(event: "frameError", frameType: number, errorCode: number, id: number): boolean;
        emit(event: "pipe", src: stream.Readable): boolean;
        emit(event: "unpipe", src: stream.Readable): boolean;
        emit(event: "streamClosed", code: number): boolean;
        emit(event: "timeout"): boolean;
        emit(event: "trailers", trailers: IncomingHttpHeaders, flags: number): boolean;
        emit(event: "wantTrailers"): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(event: "aborted", listener: () => void): this;
        on(event: "close", listener: () => void): this;
        on(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        on(event: "drain", listener: () => void): this;
        on(event: "end", listener: () => void): this;
        on(event: "error", listener: (err: Error) => void): this;
        on(event: "finish", listener: () => void): this;
        on(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        on(event: "pipe", listener: (src: stream.Readable) => void): this;
        on(event: "unpipe", listener: (src: stream.Readable) => void): this;
        on(event: "streamClosed", listener: (code: number) => void): this;
        on(event: "timeout", listener: () => void): this;
        on(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        on(event: "wantTrailers", listener: () => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(event: "aborted", listener: () => void): this;
        once(event: "close", listener: () => void): this;
        once(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        once(event: "drain", listener: () => void): this;
        once(event: "end", listener: () => void): this;
        once(event: "error", listener: (err: Error) => void): this;
        once(event: "finish", listener: () => void): this;
        once(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        once(event: "pipe", listener: (src: stream.Readable) => void): this;
        once(event: "unpipe", listener: (src: stream.Readable) => void): this;
        once(event: "streamClosed", listener: (code: number) => void): this;
        once(event: "timeout", listener: () => void): this;
        once(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        once(event: "wantTrailers", listener: () => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(event: "aborted", listener: () => void): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependListener(event: "drain", listener: () => void): this;
        prependListener(event: "end", listener: () => void): this;
        prependListener(event: "error", listener: (err: Error) => void): this;
        prependListener(event: "finish", listener: () => void): this;
        prependListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: "streamClosed", listener: (code: number) => void): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        prependListener(event: "wantTrailers", listener: () => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(event: "aborted", listener: () => void): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependOnceListener(event: "drain", listener: () => void): this;
        prependOnceListener(event: "end", listener: () => void): this;
        prependOnceListener(event: "error", listener: (err: Error) => void): this;
        prependOnceListener(event: "finish", listener: () => void): this;
        prependOnceListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependOnceListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: "streamClosed", listener: (code: number) => void): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        prependOnceListener(event: "wantTrailers", listener: () => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export interface ClientHttp2Stream extends Http2Stream {
        addListener(event: "continue", listener: () => {}): this;
        addListener(
            event: "headers",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        addListener(event: "push", listener: (headers: IncomingHttpHeaders, flags: number) => void): this;
        addListener(
            event: "response",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        addListener(event: "aborted", listener: () => void): this;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        addListener(event: "drain", listener: () => void): this;
        addListener(event: "end", listener: () => void): this;
        addListener(event: "error", listener: (err: Error) => void): this;
        addListener(event: "finish", listener: () => void): this;
        addListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        addListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        addListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        addListener(event: "streamClosed", listener: (code: number) => void): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        addListener(event: "wantTrailers", listener: () => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(event: "continue"): boolean;
        emit(
            event: "headers",
            headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
            flags: number,
            rawHeaders: string[],
        ): boolean;
        emit(event: "push", headers: IncomingHttpHeaders, flags: number): boolean;
        emit(
            event: "response",
            headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
            flags: number,
            rawHeaders: string[],
        ): boolean;
        emit(event: "aborted"): boolean;
        emit(event: "close"): boolean;
        emit(event: "data", chunk: NonSharedBuffer | string): boolean;
        emit(event: "drain"): boolean;
        emit(event: "end"): boolean;
        emit(event: "error", err: Error): boolean;
        emit(event: "finish"): boolean;
        emit(event: "frameError", frameType: number, errorCode: number, id: number): boolean;
        emit(event: "pipe", src: stream.Readable): boolean;
        emit(event: "unpipe", src: stream.Readable): boolean;
        emit(event: "streamClosed", code: number): boolean;
        emit(event: "timeout"): boolean;
        emit(event: "trailers", trailers: IncomingHttpHeaders, flags: number): boolean;
        emit(event: "wantTrailers"): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(event: "continue", listener: () => {}): this;
        on(
            event: "headers",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        on(event: "push", listener: (headers: IncomingHttpHeaders, flags: number) => void): this;
        on(
            event: "response",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        on(event: "aborted", listener: () => void): this;
        on(event: "close", listener: () => void): this;
        on(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        on(event: "drain", listener: () => void): this;
        on(event: "end", listener: () => void): this;
        on(event: "error", listener: (err: Error) => void): this;
        on(event: "finish", listener: () => void): this;
        on(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        on(event: "pipe", listener: (src: stream.Readable) => void): this;
        on(event: "unpipe", listener: (src: stream.Readable) => void): this;
        on(event: "streamClosed", listener: (code: number) => void): this;
        on(event: "timeout", listener: () => void): this;
        on(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        on(event: "wantTrailers", listener: () => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(event: "continue", listener: () => {}): this;
        once(
            event: "headers",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        once(event: "push", listener: (headers: IncomingHttpHeaders, flags: number) => void): this;
        once(
            event: "response",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        once(event: "aborted", listener: () => void): this;
        once(event: "close", listener: () => void): this;
        once(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        once(event: "drain", listener: () => void): this;
        once(event: "end", listener: () => void): this;
        once(event: "error", listener: (err: Error) => void): this;
        once(event: "finish", listener: () => void): this;
        once(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        once(event: "pipe", listener: (src: stream.Readable) => void): this;
        once(event: "unpipe", listener: (src: stream.Readable) => void): this;
        once(event: "streamClosed", listener: (code: number) => void): this;
        once(event: "timeout", listener: () => void): this;
        once(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        once(event: "wantTrailers", listener: () => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(event: "continue", listener: () => {}): this;
        prependListener(
            event: "headers",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependListener(event: "push", listener: (headers: IncomingHttpHeaders, flags: number) => void): this;
        prependListener(
            event: "response",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependListener(event: "aborted", listener: () => void): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependListener(event: "drain", listener: () => void): this;
        prependListener(event: "end", listener: () => void): this;
        prependListener(event: "error", listener: (err: Error) => void): this;
        prependListener(event: "finish", listener: () => void): this;
        prependListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: "streamClosed", listener: (code: number) => void): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        prependListener(event: "wantTrailers", listener: () => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(event: "continue", listener: () => {}): this;
        prependOnceListener(
            event: "headers",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependOnceListener(event: "push", listener: (headers: IncomingHttpHeaders, flags: number) => void): this;
        prependOnceListener(
            event: "response",
            listener: (
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependOnceListener(event: "aborted", listener: () => void): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependOnceListener(event: "drain", listener: () => void): this;
        prependOnceListener(event: "end", listener: () => void): this;
        prependOnceListener(event: "error", listener: (err: Error) => void): this;
        prependOnceListener(event: "finish", listener: () => void): this;
        prependOnceListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependOnceListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: "streamClosed", listener: (code: number) => void): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        prependOnceListener(event: "wantTrailers", listener: () => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export interface ServerHttp2Stream extends Http2Stream {
        get headersSent(): boolean;
        get pushAllowed(): boolean;
        additionalHeaders(headers: OutgoingHttpHeaders): void;
        pushStream(
            headers: OutgoingHttpHeaders,
            callback?: (err: Error | null, pushStream: ServerHttp2Stream, headers: OutgoingHttpHeaders) => void,
        ): void;
        pushStream(
            headers: OutgoingHttpHeaders,
            options?: StreamPriorityOptions,
            callback?: (err: Error | null, pushStream: ServerHttp2Stream, headers: OutgoingHttpHeaders) => void,
        ): void;
        respond(headers?: OutgoingHttpHeaders | readonly string[], options?: ServerStreamResponseOptions): void;
        respondWithFD(
            fd: number,
            headers?: OutgoingHttpHeaders,
            options?: ServerStreamFileResponseOptions,
        ): void;
        respondWithFile(
            path: string,
            headers?: OutgoingHttpHeaders,
            options?: ServerStreamFileResponseOptionsWithError,
        ): void;
    
        addListener(event: "aborted", listener: () => void): this;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        addListener(event: "drain", listener: () => void): this;
        addListener(event: "end", listener: () => void): this;
        addListener(event: "error", listener: (err: Error) => void): this;
        addListener(event: "finish", listener: () => void): this;
        addListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        addListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        addListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        addListener(event: "streamClosed", listener: (code: number) => void): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        addListener(event: "wantTrailers", listener: () => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(event: "aborted"): boolean;
        emit(event: "close"): boolean;
        emit(event: "data", chunk: NonSharedBuffer | string): boolean;
        emit(event: "drain"): boolean;
        emit(event: "end"): boolean;
        emit(event: "error", err: Error): boolean;
        emit(event: "finish"): boolean;
        emit(event: "frameError", frameType: number, errorCode: number, id: number): boolean;
        emit(event: "pipe", src: stream.Readable): boolean;
        emit(event: "unpipe", src: stream.Readable): boolean;
        emit(event: "streamClosed", code: number): boolean;
        emit(event: "timeout"): boolean;
        emit(event: "trailers", trailers: IncomingHttpHeaders, flags: number): boolean;
        emit(event: "wantTrailers"): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(event: "aborted", listener: () => void): this;
        on(event: "close", listener: () => void): this;
        on(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        on(event: "drain", listener: () => void): this;
        on(event: "end", listener: () => void): this;
        on(event: "error", listener: (err: Error) => void): this;
        on(event: "finish", listener: () => void): this;
        on(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        on(event: "pipe", listener: (src: stream.Readable) => void): this;
        on(event: "unpipe", listener: (src: stream.Readable) => void): this;
        on(event: "streamClosed", listener: (code: number) => void): this;
        on(event: "timeout", listener: () => void): this;
        on(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        on(event: "wantTrailers", listener: () => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(event: "aborted", listener: () => void): this;
        once(event: "close", listener: () => void): this;
        once(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        once(event: "drain", listener: () => void): this;
        once(event: "end", listener: () => void): this;
        once(event: "error", listener: (err: Error) => void): this;
        once(event: "finish", listener: () => void): this;
        once(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        once(event: "pipe", listener: (src: stream.Readable) => void): this;
        once(event: "unpipe", listener: (src: stream.Readable) => void): this;
        once(event: "streamClosed", listener: (code: number) => void): this;
        once(event: "timeout", listener: () => void): this;
        once(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        once(event: "wantTrailers", listener: () => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(event: "aborted", listener: () => void): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependListener(event: "drain", listener: () => void): this;
        prependListener(event: "end", listener: () => void): this;
        prependListener(event: "error", listener: (err: Error) => void): this;
        prependListener(event: "finish", listener: () => void): this;
        prependListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: "streamClosed", listener: (code: number) => void): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        prependListener(event: "wantTrailers", listener: () => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(event: "aborted", listener: () => void): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependOnceListener(event: "drain", listener: () => void): this;
        prependOnceListener(event: "end", listener: () => void): this;
        prependOnceListener(event: "error", listener: (err: Error) => void): this;
        prependOnceListener(event: "finish", listener: () => void): this;
        prependOnceListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependOnceListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: "streamClosed", listener: (code: number) => void): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: "trailers", listener: (trailers: IncomingHttpHeaders, flags: number) => void): this;
        prependOnceListener(event: "wantTrailers", listener: () => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
}
    // Http2Session
    export interface Settings {
        headerTableSize?: number | undefined;
        enablePush?: boolean | undefined;
        initialWindowSize?: number | undefined;
        maxFrameSize?: number | undefined;
        maxConcurrentStreams?: number | undefined;
        maxHeaderListSize?: number | undefined;
        /** Node's alias of maxHeaderListSize (maxHeaderListSize wins when both are set). */
        maxHeaderSize?: number | undefined;
        enableConnectProtocol?: boolean | undefined;
        customSettings?: { [key: number]: number };
    }
    export interface ClientSessionRequestOptions {
        endStream?: boolean | undefined;
        exclusive?: boolean | undefined;
        parent?: number | undefined;
        weight?: number | undefined;
        waitForTrailers?: boolean | undefined;
        signal?: AbortSignal | undefined;
    }
    export interface SessionState {
        effectiveLocalWindowSize?: number | undefined;
        effectiveRecvDataLength?: number | undefined;
        nextStreamID?: number | undefined;
        localWindowSize?: number | undefined;
        lastProcStreamID?: number | undefined;
        remoteWindowSize?: number | undefined;
        outboundQueueSize?: number | undefined;
        deflateDynamicTableSize?: number | undefined;
        inflateDynamicTableSize?: number | undefined;
    }
    export interface Http2Session extends EventEmitter {
        get alpnProtocol(): string | undefined;
        get closed(): boolean;
        get connecting(): boolean;
        get destroyed(): boolean;
        get encrypted(): boolean | undefined;
        get localSettings(): Settings;
        get originSet(): string[] | undefined;
        get pendingSettingsAck(): boolean;
        get remoteSettings(): Settings;
        get socket(): net.Socket | tls.TLSSocket;
        get state(): SessionState;
        get type(): number;
        close(callback?: () => void): void;
        /** A number first is the code (Node: destroy(code) closes with that GOAWAY code). */
        destroy(error?: Error | number, code?: number): void;
        goaway(code?: number, lastStreamID?: number, opaqueData?: Uint8Array): void;
        ping(callback: (err: Error | null, duration: number, payload: NonSharedBuffer) => void): boolean;
        ping(
            payload: Uint8Array,
            callback: (err: Error | null, duration: number, payload: NonSharedBuffer) => void,
        ): boolean;
        ref(): void;
        setLocalWindowSize(windowSize: number): void;
        setNextStreamID(id: number): void;
        setTimeout(msecs: number, callback?: () => void): void;
        settings(
            settings: Settings,
            callback?: (err: Error | null, settings: Settings, duration: number) => void,
        ): void;
        unref(): void;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "error", listener: (err: Error) => void): this;
        addListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        addListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        addListener(event: "localSettings", listener: (settings: Settings) => void): this;
        addListener(event: "ping", listener: () => void): this;
        addListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(event: "close"): boolean;
        emit(event: "error", err: Error): boolean;
        emit(event: "frameError", frameType: number, errorCode: number, id: number): boolean;
        emit(event: "goaway", errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer): boolean;
        emit(event: "localSettings", settings: Settings): boolean;
        emit(event: "ping"): boolean;
        emit(event: "remoteSettings", settings: Settings): boolean;
        emit(event: "timeout"): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(event: "close", listener: () => void): this;
        on(event: "error", listener: (err: Error) => void): this;
        on(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        on(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        on(event: "localSettings", listener: (settings: Settings) => void): this;
        on(event: "ping", listener: () => void): this;
        on(event: "remoteSettings", listener: (settings: Settings) => void): this;
        on(event: "timeout", listener: () => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(event: "close", listener: () => void): this;
        once(event: "error", listener: (err: Error) => void): this;
        once(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        once(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        once(event: "localSettings", listener: (settings: Settings) => void): this;
        once(event: "ping", listener: () => void): this;
        once(event: "remoteSettings", listener: (settings: Settings) => void): this;
        once(event: "timeout", listener: () => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "error", listener: (err: Error) => void): this;
        prependListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        prependListener(event: "localSettings", listener: (settings: Settings) => void): this;
        prependListener(event: "ping", listener: () => void): this;
        prependListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "error", listener: (err: Error) => void): this;
        prependOnceListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependOnceListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        prependOnceListener(event: "localSettings", listener: (settings: Settings) => void): this;
        prependOnceListener(event: "ping", listener: () => void): this;
        prependOnceListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export interface ClientHttp2Session extends Http2Session {
        request(
            headers?: OutgoingHttpHeaders | readonly string[],
            options?: ClientSessionRequestOptions,
        ): ClientHttp2Stream;
        addListener(event: "altsvc", listener: (alt: string, origin: string, stream: number) => void): this;
        addListener(event: "origin", listener: (origins: string[]) => void): this;
        addListener(
            event: "connect",
            listener: (session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket) => void,
        ): this;
        addListener(
            event: "stream",
            listener: (
                stream: ClientHttp2Stream,
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "error", listener: (err: Error) => void): this;
        addListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        addListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        addListener(event: "localSettings", listener: (settings: Settings) => void): this;
        addListener(event: "ping", listener: () => void): this;
        addListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(event: "altsvc", alt: string, origin: string, stream: number): boolean;
        emit(event: "origin", origins: readonly string[]): boolean;
        emit(event: "connect", session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket): boolean;
        emit(
            event: "stream",
            stream: ClientHttp2Stream,
            headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
            flags: number,
            rawHeaders: string[],
        ): boolean;
        emit(event: "close"): boolean;
        emit(event: "error", err: Error): boolean;
        emit(event: "frameError", frameType: number, errorCode: number, id: number): boolean;
        emit(event: "goaway", errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer): boolean;
        emit(event: "localSettings", settings: Settings): boolean;
        emit(event: "ping"): boolean;
        emit(event: "remoteSettings", settings: Settings): boolean;
        emit(event: "timeout"): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(event: "altsvc", listener: (alt: string, origin: string, stream: number) => void): this;
        on(event: "origin", listener: (origins: string[]) => void): this;
        on(event: "connect", listener: (session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket) => void): this;
        on(
            event: "stream",
            listener: (
                stream: ClientHttp2Stream,
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        on(event: "close", listener: () => void): this;
        on(event: "error", listener: (err: Error) => void): this;
        on(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        on(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        on(event: "localSettings", listener: (settings: Settings) => void): this;
        on(event: "ping", listener: () => void): this;
        on(event: "remoteSettings", listener: (settings: Settings) => void): this;
        on(event: "timeout", listener: () => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(event: "altsvc", listener: (alt: string, origin: string, stream: number) => void): this;
        once(event: "origin", listener: (origins: string[]) => void): this;
        once(
            event: "connect",
            listener: (session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket) => void,
        ): this;
        once(
            event: "stream",
            listener: (
                stream: ClientHttp2Stream,
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        once(event: "close", listener: () => void): this;
        once(event: "error", listener: (err: Error) => void): this;
        once(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        once(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        once(event: "localSettings", listener: (settings: Settings) => void): this;
        once(event: "ping", listener: () => void): this;
        once(event: "remoteSettings", listener: (settings: Settings) => void): this;
        once(event: "timeout", listener: () => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(event: "altsvc", listener: (alt: string, origin: string, stream: number) => void): this;
        prependListener(event: "origin", listener: (origins: string[]) => void): this;
        prependListener(
            event: "connect",
            listener: (session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket) => void,
        ): this;
        prependListener(
            event: "stream",
            listener: (
                stream: ClientHttp2Stream,
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "error", listener: (err: Error) => void): this;
        prependListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        prependListener(event: "localSettings", listener: (settings: Settings) => void): this;
        prependListener(event: "ping", listener: () => void): this;
        prependListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(event: "altsvc", listener: (alt: string, origin: string, stream: number) => void): this;
        prependOnceListener(event: "origin", listener: (origins: string[]) => void): this;
        prependOnceListener(
            event: "connect",
            listener: (session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket) => void,
        ): this;
        prependOnceListener(
            event: "stream",
            listener: (
                stream: ClientHttp2Stream,
                headers: IncomingHttpHeaders & IncomingHttpStatusHeader,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "error", listener: (err: Error) => void): this;
        prependOnceListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependOnceListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        prependOnceListener(event: "localSettings", listener: (settings: Settings) => void): this;
        prependOnceListener(event: "ping", listener: () => void): this;
        prependOnceListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export interface AlternativeServiceOptions {
        origin: number | string | url.URL;
    }
    export interface ServerHttp2Session extends Http2Session {
        get server(): Http2Server | Http2SecureServer;
        altsvc(alt: string, originOrStream?: number | string | url.URL | AlternativeServiceOptions): void;
        origin(
            ...origins: Array<
                | string
                | url.URL
                | {
                    origin: string;
                }
            >
        ): void;
        addListener(
            event: "connect",
            listener: (
                session: ServerHttp2Session,
                socket: net.Socket | tls.TLSSocket,
            ) => void,
        ): this;
        addListener(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "error", listener: (err: Error) => void): this;
        addListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        addListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        addListener(event: "localSettings", listener: (settings: Settings) => void): this;
        addListener(event: "ping", listener: () => void): this;
        addListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(
            event: "connect",
            session: ServerHttp2Session,
            socket: net.Socket | tls.TLSSocket,
        ): boolean;
        emit(
            event: "stream",
            stream: ServerHttp2Stream,
            headers: IncomingHttpHeaders,
            flags: number,
            rawHeaders: string[],
        ): boolean;
        emit(event: "close"): boolean;
        emit(event: "error", err: Error): boolean;
        emit(event: "frameError", frameType: number, errorCode: number, id: number): boolean;
        emit(event: "goaway", errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer): boolean;
        emit(event: "localSettings", settings: Settings): boolean;
        emit(event: "ping"): boolean;
        emit(event: "remoteSettings", settings: Settings): boolean;
        emit(event: "timeout"): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(
            event: "connect",
            listener: (
                session: ServerHttp2Session,
                socket: net.Socket | tls.TLSSocket,
            ) => void,
        ): this;
        on(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        on(event: "close", listener: () => void): this;
        on(event: "error", listener: (err: Error) => void): this;
        on(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        on(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        on(event: "localSettings", listener: (settings: Settings) => void): this;
        on(event: "ping", listener: () => void): this;
        on(event: "remoteSettings", listener: (settings: Settings) => void): this;
        on(event: "timeout", listener: () => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(
            event: "connect",
            listener: (
                session: ServerHttp2Session,
                socket: net.Socket | tls.TLSSocket,
            ) => void,
        ): this;
        once(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        once(event: "close", listener: () => void): this;
        once(event: "error", listener: (err: Error) => void): this;
        once(event: "frameError", listener: (frameType: number, errorCode: number, id: number) => void): this;
        once(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        once(event: "localSettings", listener: (settings: Settings) => void): this;
        once(event: "ping", listener: () => void): this;
        once(event: "remoteSettings", listener: (settings: Settings) => void): this;
        once(event: "timeout", listener: () => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(
            event: "connect",
            listener: (
                session: ServerHttp2Session,
                socket: net.Socket | tls.TLSSocket,
            ) => void,
        ): this;
        prependListener(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "error", listener: (err: Error) => void): this;
        prependListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        prependListener(event: "localSettings", listener: (settings: Settings) => void): this;
        prependListener(event: "ping", listener: () => void): this;
        prependListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(
            event: "connect",
            listener: (
                session: ServerHttp2Session,
                socket: net.Socket | tls.TLSSocket,
            ) => void,
        ): this;
        prependOnceListener(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "error", listener: (err: Error) => void): this;
        prependOnceListener(
            event: "frameError",
            listener: (frameType: number, errorCode: number, id: number) => void,
        ): this;
        prependOnceListener(
            event: "goaway",
            listener: (errorCode: number, lastStreamID: number, opaqueData?: NonSharedBuffer) => void,
        ): this;
        prependOnceListener(event: "localSettings", listener: (settings: Settings) => void): this;
        prependOnceListener(event: "ping", listener: () => void): this;
        prependOnceListener(event: "remoteSettings", listener: (settings: Settings) => void): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    // Http2Server
    export interface SessionOptions {
        maxDeflateDynamicTableSize?: number | undefined;
        maxSettings?: number | undefined;
        maxSessionMemory?: number | undefined;
        maxHeaderListPairs?: number | undefined;
        maxOutstandingPings?: number | undefined;
        maxOutstandingSettings?: number | undefined;
        maxSendHeaderBlockLength?: number | undefined;
        paddingStrategy?: number | undefined;
        peerMaxConcurrentStreams?: number | undefined;
        settings?: Settings | undefined;
        remoteCustomSettings?: number[] | undefined;
        unknownProtocolTimeout?: number | undefined;
        strictFieldWhitespaceValidation?: boolean | undefined;
    }
    export interface ClientSessionOptions extends SessionOptions {
        maxReservedRemoteStreams?: number | undefined;
        createConnection?: ((authority: url.URL, option: SessionOptions) => stream.Duplex) | undefined;
        protocol?: "http:" | "https:" | undefined;
    }
    export interface ServerSessionOptions extends SessionOptions {
        maxSessionRejectedStreams?: number | undefined;
        maxSessionInvalidFrames?: number | undefined;
        streamResetBurst?: number | undefined;
        streamResetRate?: number | undefined;
        // `Http1IncomingMessage` / `Http1ServerResponse` (the classes of the HTTP/1 fallback) are NOT declared: the
        // runtime does not read them (the HTTP/1 server only reads `IncomingMessage`/`ServerResponse`), so accepting
        // them would be an option that silently does nothing (KNOWN_ISSUES §253).
        Http2ServerRequest?: typeof Http2ServerRequest | undefined;
        Http2ServerResponse?: typeof Http2ServerResponse | undefined;
    }
    export interface SecureClientSessionOptions extends ClientSessionOptions, tls.ConnectionOptions {}
    export interface SecureServerSessionOptions extends ServerSessionOptions, tls.TlsOptions {}
    export interface ServerOptions extends ServerSessionOptions {}
    export interface SecureServerOptions extends SecureServerSessionOptions {
        allowHTTP1?: boolean | undefined;
        origins?: string[] | undefined;
    }
    interface HTTP2ServerCommon {
        /** The idle timeout given to each session (0: none), set by setTimeout. */
        timeout: number;
        setTimeout(msec?: number, callback?: () => void): this;
        updateSettings(settings: Settings): void;
    }
    export interface Http2Server extends net.Server, HTTP2ServerCommon {
        addListener(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        addListener(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        addListener(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        addListener(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        addListener(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(
            event: "checkContinue",
            request: Http2ServerRequest,
            response: Http2ServerResponse,
        ): boolean;
        emit(event: "request", request: Http2ServerRequest, response: Http2ServerResponse): boolean;
        emit(
            event: "session",
            session: ServerHttp2Session,
        ): boolean;
        emit(
            event: "sessionError",
            err: Error,
            session: ServerHttp2Session,
        ): boolean;
        emit(
            event: "stream",
            stream: ServerHttp2Stream,
            headers: IncomingHttpHeaders,
            flags: number,
            rawHeaders: string[],
        ): boolean;
        emit(event: "timeout"): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        on(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        on(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        on(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        on(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        on(event: "timeout", listener: () => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        once(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        once(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        once(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        once(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        once(event: "timeout", listener: () => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependListener(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependListener(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        prependListener(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        prependListener(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependOnceListener(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependOnceListener(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        prependOnceListener(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        prependOnceListener(
            event: "stream",
            listener: (
                stream: ServerHttp2Stream,
                headers: IncomingHttpHeaders,
                flags: number,
                rawHeaders: string[],
            ) => void,
        ): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export interface Http2SecureServer extends tls.Server, HTTP2ServerCommon {
        addListener(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        addListener(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        addListener(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        addListener(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        addListener(
            event: "stream",
            listener: (stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number) => void,
        ): this;
        addListener(event: "timeout", listener: () => void): this;
        addListener(event: "unknownProtocol", listener: (socket: tls.TLSSocket) => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(
            event: "checkContinue",
            request: Http2ServerRequest,
            response: Http2ServerResponse,
        ): boolean;
        emit(event: "request", request: Http2ServerRequest, response: Http2ServerResponse): boolean;
        emit(
            event: "session",
            session: ServerHttp2Session,
        ): boolean;
        emit(
            event: "sessionError",
            err: Error,
            session: ServerHttp2Session,
        ): boolean;
        emit(event: "stream", stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number): boolean;
        emit(event: "timeout"): boolean;
        emit(event: "unknownProtocol", socket: tls.TLSSocket): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        on(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        on(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        on(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        on(
            event: "stream",
            listener: (stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number) => void,
        ): this;
        on(event: "timeout", listener: () => void): this;
        on(event: "unknownProtocol", listener: (socket: tls.TLSSocket) => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        once(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        once(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        once(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        once(
            event: "stream",
            listener: (stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number) => void,
        ): this;
        once(event: "timeout", listener: () => void): this;
        once(event: "unknownProtocol", listener: (socket: tls.TLSSocket) => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependListener(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependListener(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        prependListener(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        prependListener(
            event: "stream",
            listener: (stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number) => void,
        ): this;
        prependListener(event: "timeout", listener: () => void): this;
        prependListener(event: "unknownProtocol", listener: (socket: tls.TLSSocket) => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(
            event: "checkContinue",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependOnceListener(
            event: "request",
            listener: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
        ): this;
        prependOnceListener(
            event: "session",
            listener: (session: ServerHttp2Session) => void,
        ): this;
        prependOnceListener(
            event: "sessionError",
            listener: (
                err: Error,
                session: ServerHttp2Session,
            ) => void,
        ): this;
        prependOnceListener(
            event: "stream",
            listener: (stream: ServerHttp2Stream, headers: IncomingHttpHeaders, flags: number) => void,
        ): this;
        prependOnceListener(event: "timeout", listener: () => void): this;
        prependOnceListener(event: "unknownProtocol", listener: (socket: tls.TLSSocket) => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export class Http2ServerRequest extends stream.Readable {
        constructor(
            stream: ServerHttp2Stream,
            headers: IncomingHttpHeaders,
            options: stream.ReadableOptions,
            rawHeaders: readonly string[],
        );
        get aborted(): boolean;
        get authority(): string;
        get connection(): net.Socket | tls.TLSSocket;
        get complete(): boolean;
        get headers(): IncomingHttpHeaders;
        get httpVersion(): string;
        get httpVersionMinor(): number;
        get httpVersionMajor(): number;
        get method(): string;
        set method(value: string);
        get rawHeaders(): string[];
        get rawTrailers(): string[];
        get scheme(): string;
        get socket(): net.Socket | tls.TLSSocket;
        get stream(): ServerHttp2Stream;
        get trailers(): IncomingHttpHeaders;
        get url(): string;
        set url(value: string);
        setTimeout(msecs: number, callback?: () => void): void;
        read(size?: number): NonSharedBuffer | string | null;
        addListener(event: "aborted", listener: (hadError: boolean, code: number) => void): this;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        addListener(event: "end", listener: () => void): this;
        addListener(event: "readable", listener: () => void): this;
        addListener(event: "error", listener: (err: Error) => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(event: "aborted", hadError: boolean, code: number): boolean;
        emit(event: "close"): boolean;
        emit(event: "data", chunk: NonSharedBuffer | string): boolean;
        emit(event: "end"): boolean;
        emit(event: "readable"): boolean;
        emit(event: "error", err: Error): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(event: "aborted", listener: (hadError: boolean, code: number) => void): this;
        on(event: "close", listener: () => void): this;
        on(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        on(event: "end", listener: () => void): this;
        on(event: "readable", listener: () => void): this;
        on(event: "error", listener: (err: Error) => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(event: "aborted", listener: (hadError: boolean, code: number) => void): this;
        once(event: "close", listener: () => void): this;
        once(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        once(event: "end", listener: () => void): this;
        once(event: "readable", listener: () => void): this;
        once(event: "error", listener: (err: Error) => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(event: "aborted", listener: (hadError: boolean, code: number) => void): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependListener(event: "end", listener: () => void): this;
        prependListener(event: "readable", listener: () => void): this;
        prependListener(event: "error", listener: (err: Error) => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(event: "aborted", listener: (hadError: boolean, code: number) => void): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "data", listener: (chunk: NonSharedBuffer | string) => void): this;
        prependOnceListener(event: "end", listener: () => void): this;
        prependOnceListener(event: "readable", listener: () => void): this;
        prependOnceListener(event: "error", listener: (err: Error) => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export class Http2ServerResponse extends stream.Writable {
        constructor(stream: ServerHttp2Stream);
        get connection(): net.Socket | tls.TLSSocket;
        appendHeader(name: string, value: string | string[]): void;
        get finished(): boolean;
        get headersSent(): boolean;
        /** The request of this response; assignable to `null` (the runtime keeps whatever is written). */
        req: Http2ServerRequest | null;
        get socket(): net.Socket | tls.TLSSocket;
        get stream(): ServerHttp2Stream;
        get sendDate(): boolean;
        set sendDate(value: boolean);
        get statusCode(): number;
        set statusCode(value: number);
        get statusMessage(): string;
        set statusMessage(value: string);
        flushHeaders(): void;
        setTrailer(name: string, value: string | string[]): void;
        addTrailers(trailers: OutgoingHttpHeaders): void;
        end(callback?: () => void): this;
        end(data: string | Uint8Array, callback?: () => void): this;
        end(data: string | Uint8Array, encoding: BufferEncoding, callback?: () => void): this;
        getHeader(name: string): string;
        getHeaderNames(): string[];
        getHeaders(): OutgoingHttpHeaders;
        hasHeader(name: string): boolean;
        removeHeader(name: string): void;
        setHeader(name: string, value: number | string | readonly string[]): void;
        setTimeout(msecs: number, callback?: () => void): void;
        write(chunk: string | Uint8Array, callback?: (err: Error) => void): boolean;
        write(chunk: string | Uint8Array, encoding: BufferEncoding, callback?: (err: Error) => void): boolean;
        writeContinue(): boolean;
        writeEarlyHints(hints: Record<string, string | string[]>): boolean;
        writeHead(statusCode: number, headers?: OutgoingHttpHeaders | readonly string[]): this;
        writeHead(statusCode: number, statusMessage: string, headers?: OutgoingHttpHeaders | readonly string[]): this;
        createPushResponse(
            headers: OutgoingHttpHeaders,
            callback: (err: Error | null, res: Http2ServerResponse) => void,
        ): void;
        addListener(event: "close", listener: () => void): this;
        addListener(event: "drain", listener: () => void): this;
        addListener(event: "error", listener: (error: Error) => void): this;
        addListener(event: "finish", listener: () => void): this;
        addListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        addListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        addListener(event: string | symbol, listener: (...args: any[]) => void): this;
        emit(event: "close"): boolean;
        emit(event: "drain"): boolean;
        emit(event: "error", error: Error): boolean;
        emit(event: "finish"): boolean;
        emit(event: "pipe", src: stream.Readable): boolean;
        emit(event: "unpipe", src: stream.Readable): boolean;
        emit(event: string | symbol, ...args: any[]): boolean;
        on(event: "close", listener: () => void): this;
        on(event: "drain", listener: () => void): this;
        on(event: "error", listener: (error: Error) => void): this;
        on(event: "finish", listener: () => void): this;
        on(event: "pipe", listener: (src: stream.Readable) => void): this;
        on(event: "unpipe", listener: (src: stream.Readable) => void): this;
        on(event: string | symbol, listener: (...args: any[]) => void): this;
        once(event: "close", listener: () => void): this;
        once(event: "drain", listener: () => void): this;
        once(event: "error", listener: (error: Error) => void): this;
        once(event: "finish", listener: () => void): this;
        once(event: "pipe", listener: (src: stream.Readable) => void): this;
        once(event: "unpipe", listener: (src: stream.Readable) => void): this;
        once(event: string | symbol, listener: (...args: any[]) => void): this;
        prependListener(event: "close", listener: () => void): this;
        prependListener(event: "drain", listener: () => void): this;
        prependListener(event: "error", listener: (error: Error) => void): this;
        prependListener(event: "finish", listener: () => void): this;
        prependListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependListener(event: string | symbol, listener: (...args: any[]) => void): this;
        prependOnceListener(event: "close", listener: () => void): this;
        prependOnceListener(event: "drain", listener: () => void): this;
        prependOnceListener(event: "error", listener: (error: Error) => void): this;
        prependOnceListener(event: "finish", listener: () => void): this;
        prependOnceListener(event: "pipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: "unpipe", listener: (src: stream.Readable) => void): this;
        prependOnceListener(event: string | symbol, listener: (...args: any[]) => void): this;
    }
    export namespace constants {
        const NGHTTP2_ERR_FRAME_SIZE_ERROR: number;
        const NGHTTP2_SESSION_SERVER: number;
        const NGHTTP2_SESSION_CLIENT: number;
        const NGHTTP2_STREAM_STATE_IDLE: number;
        const NGHTTP2_STREAM_STATE_OPEN: number;
        const NGHTTP2_STREAM_STATE_RESERVED_LOCAL: number;
        const NGHTTP2_STREAM_STATE_RESERVED_REMOTE: number;
        const NGHTTP2_STREAM_STATE_HALF_CLOSED_LOCAL: number;
        const NGHTTP2_STREAM_STATE_HALF_CLOSED_REMOTE: number;
        const NGHTTP2_STREAM_STATE_CLOSED: number;
        const NGHTTP2_FLAG_NONE: number;
        const NGHTTP2_FLAG_END_STREAM: number;
        const NGHTTP2_FLAG_END_HEADERS: number;
        const NGHTTP2_FLAG_ACK: number;
        const NGHTTP2_FLAG_PADDED: number;
        const NGHTTP2_FLAG_PRIORITY: number;
        const DEFAULT_SETTINGS_HEADER_TABLE_SIZE: number;
        const DEFAULT_SETTINGS_ENABLE_PUSH: number;
        const DEFAULT_SETTINGS_MAX_CONCURRENT_STREAMS: number;
        const DEFAULT_SETTINGS_INITIAL_WINDOW_SIZE: number;
        const DEFAULT_SETTINGS_MAX_FRAME_SIZE: number;
        const DEFAULT_SETTINGS_MAX_HEADER_LIST_SIZE: number;
        const DEFAULT_SETTINGS_ENABLE_CONNECT_PROTOCOL: number;
        const MAX_MAX_FRAME_SIZE: number;
        const MIN_MAX_FRAME_SIZE: number;
        const MAX_INITIAL_WINDOW_SIZE: number;
        const NGHTTP2_SETTINGS_HEADER_TABLE_SIZE: number;
        const NGHTTP2_SETTINGS_ENABLE_PUSH: number;
        const NGHTTP2_SETTINGS_MAX_CONCURRENT_STREAMS: number;
        const NGHTTP2_SETTINGS_INITIAL_WINDOW_SIZE: number;
        const NGHTTP2_SETTINGS_MAX_FRAME_SIZE: number;
        const NGHTTP2_SETTINGS_MAX_HEADER_LIST_SIZE: number;
        const NGHTTP2_SETTINGS_ENABLE_CONNECT_PROTOCOL: number;
        const PADDING_STRATEGY_NONE: number;
        const PADDING_STRATEGY_ALIGNED: number;
        const PADDING_STRATEGY_MAX: number;
        const PADDING_STRATEGY_CALLBACK: number;
        const NGHTTP2_NO_ERROR: number;
        const NGHTTP2_PROTOCOL_ERROR: number;
        const NGHTTP2_INTERNAL_ERROR: number;
        const NGHTTP2_FLOW_CONTROL_ERROR: number;
        const NGHTTP2_SETTINGS_TIMEOUT: number;
        const NGHTTP2_STREAM_CLOSED: number;
        const NGHTTP2_FRAME_SIZE_ERROR: number;
        const NGHTTP2_REFUSED_STREAM: number;
        const NGHTTP2_CANCEL: number;
        const NGHTTP2_COMPRESSION_ERROR: number;
        const NGHTTP2_CONNECT_ERROR: number;
        const NGHTTP2_ENHANCE_YOUR_CALM: number;
        const NGHTTP2_INADEQUATE_SECURITY: number;
        const NGHTTP2_HTTP_1_1_REQUIRED: number;
        const NGHTTP2_DEFAULT_WEIGHT: number;
        const HTTP2_HEADER_STATUS: string;
        const HTTP2_HEADER_METHOD: string;
        const HTTP2_HEADER_AUTHORITY: string;
        const HTTP2_HEADER_SCHEME: string;
        const HTTP2_HEADER_PATH: string;
        const HTTP2_HEADER_PROTOCOL: string;
        const HTTP2_HEADER_ACCEPT_ENCODING: string;
        const HTTP2_HEADER_ACCEPT_LANGUAGE: string;
        const HTTP2_HEADER_ACCEPT_RANGES: string;
        const HTTP2_HEADER_ACCEPT: string;
        const HTTP2_HEADER_ACCESS_CONTROL_ALLOW_CREDENTIALS: string;
        const HTTP2_HEADER_ACCESS_CONTROL_ALLOW_HEADERS: string;
        const HTTP2_HEADER_ACCESS_CONTROL_ALLOW_METHODS: string;
        const HTTP2_HEADER_ACCESS_CONTROL_ALLOW_ORIGIN: string;
        const HTTP2_HEADER_ACCESS_CONTROL_EXPOSE_HEADERS: string;
        const HTTP2_HEADER_ACCESS_CONTROL_REQUEST_HEADERS: string;
        const HTTP2_HEADER_ACCESS_CONTROL_REQUEST_METHOD: string;
        const HTTP2_HEADER_AGE: string;
        const HTTP2_HEADER_AUTHORIZATION: string;
        const HTTP2_HEADER_CACHE_CONTROL: string;
        const HTTP2_HEADER_CONNECTION: string;
        const HTTP2_HEADER_CONTENT_DISPOSITION: string;
        const HTTP2_HEADER_CONTENT_ENCODING: string;
        const HTTP2_HEADER_CONTENT_LENGTH: string;
        const HTTP2_HEADER_CONTENT_TYPE: string;
        const HTTP2_HEADER_COOKIE: string;
        const HTTP2_HEADER_DATE: string;
        const HTTP2_HEADER_ETAG: string;
        const HTTP2_HEADER_FORWARDED: string;
        const HTTP2_HEADER_HOST: string;
        const HTTP2_HEADER_IF_MODIFIED_SINCE: string;
        const HTTP2_HEADER_IF_NONE_MATCH: string;
        const HTTP2_HEADER_IF_RANGE: string;
        const HTTP2_HEADER_LAST_MODIFIED: string;
        const HTTP2_HEADER_LINK: string;
        const HTTP2_HEADER_LOCATION: string;
        const HTTP2_HEADER_RANGE: string;
        const HTTP2_HEADER_REFERER: string;
        const HTTP2_HEADER_SERVER: string;
        const HTTP2_HEADER_SET_COOKIE: string;
        const HTTP2_HEADER_STRICT_TRANSPORT_SECURITY: string;
        const HTTP2_HEADER_TRANSFER_ENCODING: string;
        const HTTP2_HEADER_TE: string;
        const HTTP2_HEADER_UPGRADE_INSECURE_REQUESTS: string;
        const HTTP2_HEADER_UPGRADE: string;
        const HTTP2_HEADER_USER_AGENT: string;
        const HTTP2_HEADER_VARY: string;
        const HTTP2_HEADER_X_CONTENT_TYPE_OPTIONS: string;
        const HTTP2_HEADER_X_FRAME_OPTIONS: string;
        const HTTP2_HEADER_KEEP_ALIVE: string;
        const HTTP2_HEADER_PROXY_CONNECTION: string;
        const HTTP2_HEADER_X_XSS_PROTECTION: string;
        const HTTP2_HEADER_ALT_SVC: string;
        const HTTP2_HEADER_CONTENT_SECURITY_POLICY: string;
        const HTTP2_HEADER_EARLY_DATA: string;
        const HTTP2_HEADER_EXPECT_CT: string;
        const HTTP2_HEADER_ORIGIN: string;
        const HTTP2_HEADER_PURPOSE: string;
        const HTTP2_HEADER_TIMING_ALLOW_ORIGIN: string;
        const HTTP2_HEADER_X_FORWARDED_FOR: string;
        const HTTP2_HEADER_PRIORITY: string;
        const HTTP2_HEADER_ACCEPT_CHARSET: string;
        const HTTP2_HEADER_ACCESS_CONTROL_MAX_AGE: string;
        const HTTP2_HEADER_ALLOW: string;
        const HTTP2_HEADER_CONTENT_LANGUAGE: string;
        const HTTP2_HEADER_CONTENT_LOCATION: string;
        const HTTP2_HEADER_CONTENT_MD5: string;
        const HTTP2_HEADER_CONTENT_RANGE: string;
        const HTTP2_HEADER_DNT: string;
        const HTTP2_HEADER_EXPECT: string;
        const HTTP2_HEADER_EXPIRES: string;
        const HTTP2_HEADER_FROM: string;
        const HTTP2_HEADER_IF_MATCH: string;
        const HTTP2_HEADER_IF_UNMODIFIED_SINCE: string;
        const HTTP2_HEADER_MAX_FORWARDS: string;
        const HTTP2_HEADER_PREFER: string;
        const HTTP2_HEADER_PROXY_AUTHENTICATE: string;
        const HTTP2_HEADER_PROXY_AUTHORIZATION: string;
        const HTTP2_HEADER_REFRESH: string;
        const HTTP2_HEADER_RETRY_AFTER: string;
        const HTTP2_HEADER_TRAILER: string;
        const HTTP2_HEADER_TK: string;
        const HTTP2_HEADER_VIA: string;
        const HTTP2_HEADER_WARNING: string;
        const HTTP2_HEADER_WWW_AUTHENTICATE: string;
        const HTTP2_HEADER_HTTP2_SETTINGS: string;
        const HTTP2_METHOD_ACL: string;
        const HTTP2_METHOD_BASELINE_CONTROL: string;
        const HTTP2_METHOD_BIND: string;
        const HTTP2_METHOD_CHECKIN: string;
        const HTTP2_METHOD_CHECKOUT: string;
        const HTTP2_METHOD_CONNECT: string;
        const HTTP2_METHOD_COPY: string;
        const HTTP2_METHOD_DELETE: string;
        const HTTP2_METHOD_GET: string;
        const HTTP2_METHOD_HEAD: string;
        const HTTP2_METHOD_LABEL: string;
        const HTTP2_METHOD_LINK: string;
        const HTTP2_METHOD_LOCK: string;
        const HTTP2_METHOD_MERGE: string;
        const HTTP2_METHOD_MKACTIVITY: string;
        const HTTP2_METHOD_MKCALENDAR: string;
        const HTTP2_METHOD_MKCOL: string;
        const HTTP2_METHOD_MKREDIRECTREF: string;
        const HTTP2_METHOD_MKWORKSPACE: string;
        const HTTP2_METHOD_MOVE: string;
        const HTTP2_METHOD_OPTIONS: string;
        const HTTP2_METHOD_ORDERPATCH: string;
        const HTTP2_METHOD_PATCH: string;
        const HTTP2_METHOD_POST: string;
        const HTTP2_METHOD_PRI: string;
        const HTTP2_METHOD_PROPFIND: string;
        const HTTP2_METHOD_PROPPATCH: string;
        const HTTP2_METHOD_PUT: string;
        const HTTP2_METHOD_REBIND: string;
        const HTTP2_METHOD_REPORT: string;
        const HTTP2_METHOD_SEARCH: string;
        const HTTP2_METHOD_TRACE: string;
        const HTTP2_METHOD_UNBIND: string;
        const HTTP2_METHOD_UNCHECKOUT: string;
        const HTTP2_METHOD_UNLINK: string;
        const HTTP2_METHOD_UNLOCK: string;
        const HTTP2_METHOD_UPDATE: string;
        const HTTP2_METHOD_UPDATEREDIRECTREF: string;
        const HTTP2_METHOD_VERSION_CONTROL: string;
        const HTTP_STATUS_CONTINUE: number;
        const HTTP_STATUS_SWITCHING_PROTOCOLS: number;
        const HTTP_STATUS_PROCESSING: number;
        const HTTP_STATUS_EARLY_HINTS: number;
        const HTTP_STATUS_OK: number;
        const HTTP_STATUS_CREATED: number;
        const HTTP_STATUS_ACCEPTED: number;
        const HTTP_STATUS_NON_AUTHORITATIVE_INFORMATION: number;
        const HTTP_STATUS_NO_CONTENT: number;
        const HTTP_STATUS_RESET_CONTENT: number;
        const HTTP_STATUS_PARTIAL_CONTENT: number;
        const HTTP_STATUS_MULTI_STATUS: number;
        const HTTP_STATUS_ALREADY_REPORTED: number;
        const HTTP_STATUS_IM_USED: number;
        const HTTP_STATUS_MULTIPLE_CHOICES: number;
        const HTTP_STATUS_MOVED_PERMANENTLY: number;
        const HTTP_STATUS_FOUND: number;
        const HTTP_STATUS_SEE_OTHER: number;
        const HTTP_STATUS_NOT_MODIFIED: number;
        const HTTP_STATUS_USE_PROXY: number;
        const HTTP_STATUS_TEMPORARY_REDIRECT: number;
        const HTTP_STATUS_PERMANENT_REDIRECT: number;
        const HTTP_STATUS_BAD_REQUEST: number;
        const HTTP_STATUS_UNAUTHORIZED: number;
        const HTTP_STATUS_PAYMENT_REQUIRED: number;
        const HTTP_STATUS_FORBIDDEN: number;
        const HTTP_STATUS_NOT_FOUND: number;
        const HTTP_STATUS_METHOD_NOT_ALLOWED: number;
        const HTTP_STATUS_NOT_ACCEPTABLE: number;
        const HTTP_STATUS_PROXY_AUTHENTICATION_REQUIRED: number;
        const HTTP_STATUS_REQUEST_TIMEOUT: number;
        const HTTP_STATUS_CONFLICT: number;
        const HTTP_STATUS_GONE: number;
        const HTTP_STATUS_LENGTH_REQUIRED: number;
        const HTTP_STATUS_PRECONDITION_FAILED: number;
        const HTTP_STATUS_PAYLOAD_TOO_LARGE: number;
        const HTTP_STATUS_URI_TOO_LONG: number;
        const HTTP_STATUS_UNSUPPORTED_MEDIA_TYPE: number;
        const HTTP_STATUS_RANGE_NOT_SATISFIABLE: number;
        const HTTP_STATUS_EXPECTATION_FAILED: number;
        const HTTP_STATUS_TEAPOT: number;
        const HTTP_STATUS_MISDIRECTED_REQUEST: number;
        const HTTP_STATUS_UNPROCESSABLE_ENTITY: number;
        const HTTP_STATUS_LOCKED: number;
        const HTTP_STATUS_FAILED_DEPENDENCY: number;
        const HTTP_STATUS_TOO_EARLY: number;
        const HTTP_STATUS_UPGRADE_REQUIRED: number;
        const HTTP_STATUS_PRECONDITION_REQUIRED: number;
        const HTTP_STATUS_TOO_MANY_REQUESTS: number;
        const HTTP_STATUS_REQUEST_HEADER_FIELDS_TOO_LARGE: number;
        const HTTP_STATUS_UNAVAILABLE_FOR_LEGAL_REASONS: number;
        const HTTP_STATUS_INTERNAL_SERVER_ERROR: number;
        const HTTP_STATUS_NOT_IMPLEMENTED: number;
        const HTTP_STATUS_BAD_GATEWAY: number;
        const HTTP_STATUS_SERVICE_UNAVAILABLE: number;
        const HTTP_STATUS_GATEWAY_TIMEOUT: number;
        const HTTP_STATUS_HTTP_VERSION_NOT_SUPPORTED: number;
        const HTTP_STATUS_VARIANT_ALSO_NEGOTIATES: number;
        const HTTP_STATUS_INSUFFICIENT_STORAGE: number;
        const HTTP_STATUS_LOOP_DETECTED: number;
        const HTTP_STATUS_BANDWIDTH_LIMIT_EXCEEDED: number;
        const HTTP_STATUS_NOT_EXTENDED: number;
        const HTTP_STATUS_NETWORK_AUTHENTICATION_REQUIRED: number;
    }
    /** The key of a header object (or raw list) that names its never-indexed headers. */
    export const sensitiveHeaders: string;
    export function getDefaultSettings(): Settings;
    export function getPackedSettings(settings: Settings): NonSharedBuffer;
    export function getUnpackedSettings(buf: Uint8Array): Settings;
    export function createServer(
        onRequestHandler?: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
    ): Http2Server;
    /** With Http2ServerRequest/Http2ServerResponse classes in the options, the handler gets their instances. */
    export function createServer<
        Request extends typeof Http2ServerRequest = typeof Http2ServerRequest,
        Response extends typeof Http2ServerResponse = typeof Http2ServerResponse,
    >(
        options: ServerOptions & { Http2ServerRequest?: Request; Http2ServerResponse?: Response },
        onRequestHandler?: (request: InstanceType<Request>, response: InstanceType<Response>) => void,
    ): Http2Server;
    export function createSecureServer(
        onRequestHandler?: (request: Http2ServerRequest, response: Http2ServerResponse) => void,
    ): Http2SecureServer;
    export function createSecureServer<
        Request extends typeof Http2ServerRequest = typeof Http2ServerRequest,
        Response extends typeof Http2ServerResponse = typeof Http2ServerResponse,
    >(
        options: SecureServerOptions & { allowHTTP1?: false | undefined; Http2ServerRequest?: Request; Http2ServerResponse?: Response },
        onRequestHandler?: (request: InstanceType<Request>, response: InstanceType<Response>) => void,
    ): Http2SecureServer;
    /**
     * With `allowHTTP1` a connection that negotiates `http/1.1` is served by the HTTP/1 server, so the same
     * 'request' listener gets an `IncomingMessage`/`ServerResponse` pair there and an Http2 pair on `h2`.
     * The listener tells them apart (`request.httpVersion === "2.0"`, `instanceof Http2ServerRequest`).
     */
    export function createSecureServer<
        Request extends typeof Http2ServerRequest = typeof Http2ServerRequest,
        Response extends typeof Http2ServerResponse = typeof Http2ServerResponse,
    >(
        options: SecureServerOptions & { allowHTTP1?: boolean | undefined; Http2ServerRequest?: Request; Http2ServerResponse?: Response },
        onRequestHandler?: (
            request: InstanceType<Request> | IncomingMessage,
            response: InstanceType<Response> | ServerResponse,
        ) => void,
    ): Http2SecureServer;
    /** What connect reads of an authority that is not a string: a URL or an object with its fields (Node). */
    export interface AuthorityLike {
        protocol?: string | null;
        hostname?: string | null;
        host?: string | null;
        port?: string | number | null;
    }
    export function connect(
        authority: string | url.URL | AuthorityLike,
        listener: (session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket) => void,
    ): ClientHttp2Session;
    export function connect(
        authority: string | url.URL | AuthorityLike,
        options?: ClientSessionOptions | SecureClientSessionOptions,
        listener?: (session: ClientHttp2Session, socket: net.Socket | tls.TLSSocket) => void,
    ): ClientHttp2Session;
    export function performServerHandshake(
        socket: stream.Duplex,
        options?: ServerOptions,
    ): ServerHttp2Session;
}

declare module "native:dns" {
  /** getaddrinfo flags of the system (AI_ADDRCONFIG, AI_V4MAPPED, AI_ALL). */
  export const ADDRCONFIG: number;
  export const V4MAPPED: number;
  export const ALL: number;
  export interface LookupOptions {
    family?: number | "IPv4" | "IPv6" | undefined;
    hints?: number | undefined;
    all?: boolean | undefined;
    order?: "ipv4first" | "ipv6first" | "verbatim" | undefined;
    verbatim?: boolean | undefined;
  }
  export interface LookupOneOptions extends LookupOptions {
    all?: false | undefined;
  }
  export interface LookupAllOptions extends LookupOptions {
    all: true;
  }
  export interface LookupAddress {
    address: string;
    family: number;
  }
  /** Node's DNSException: `getaddrinfo ENOTFOUND host`, with the libuv errno. */
  export interface LookupError extends Error {
    errno?: number;
    code?: string;
    syscall?: string;
    hostname?: string;
  }
  export function lookup(hostname: string, family: number, callback: (err: LookupError | null, address: string, family: number) => void): void;
  export function lookup(hostname: string, options: LookupOneOptions, callback: (err: LookupError | null, address: string, family: number) => void): void;
  export function lookup(hostname: string, options: LookupAllOptions, callback: (err: LookupError | null, addresses: LookupAddress[]) => void): void;
  export function lookup(hostname: string, options: LookupOptions, callback: (err: LookupError | null, address: string | LookupAddress[], family: number) => void): void;
  export function lookup(hostname: string, callback: (err: LookupError | null, address: string, family: number) => void): void;
  export function getDefaultResultOrder(): "ipv4first" | "ipv6first" | "verbatim";
  export function setDefaultResultOrder(order: "ipv4first" | "ipv6first" | "verbatim"): void;
  export const NODATA: "ENODATA";
  export const FORMERR: "EFORMERR";
  export const SERVFAIL: "ESERVFAIL";
  export const NOTFOUND: "ENOTFOUND";
  export const NOTIMP: "ENOTIMP";
  export const REFUSED: "EREFUSED";
  export const BADQUERY: "EBADQUERY";
  export const BADNAME: "EBADNAME";
  export const BADFAMILY: "EBADFAMILY";
  export const BADRESP: "EBADRESP";
  export const CONNREFUSED: "ECONNREFUSED";
  export const TIMEOUT: "ETIMEOUT";
  export const EOF: "EOF";
  export const FILE: "EFILE";
  export const NOMEM: "ENOMEM";
  export const DESTRUCTION: "EDESTRUCTION";
  export const BADSTR: "EBADSTR";
  export const BADFLAGS: "EBADFLAGS";
  export const NONAME: "ENONAME";
  export const BADHINTS: "EBADHINTS";
  export const NOTINITIALIZED: "ENOTINITIALIZED";
  export const CANCELLED: "ECANCELLED";
  export namespace promises {
    function lookup(hostname: string, family: number): Promise<LookupAddress>;
    function lookup(hostname: string, options: LookupOneOptions): Promise<LookupAddress>;
    function lookup(hostname: string, options: LookupAllOptions): Promise<LookupAddress[]>;
    function lookup(hostname: string, options?: LookupOptions): Promise<LookupAddress | LookupAddress[]>;
    function getDefaultResultOrder(): "ipv4first" | "ipv6first" | "verbatim";
    function setDefaultResultOrder(order: "ipv4first" | "ipv6first" | "verbatim"): void;
  }
  const dns: {
    lookup: typeof lookup;
    getDefaultResultOrder: typeof getDefaultResultOrder;
    setDefaultResultOrder: typeof setDefaultResultOrder;
    promises: typeof promises;
    ADDRCONFIG: number;
    V4MAPPED: number;
    ALL: number;
    NODATA: "ENODATA";
    FORMERR: "EFORMERR";
    SERVFAIL: "ESERVFAIL";
    NOTFOUND: "ENOTFOUND";
    NOTIMP: "ENOTIMP";
    REFUSED: "EREFUSED";
    BADQUERY: "EBADQUERY";
    BADNAME: "EBADNAME";
    BADFAMILY: "EBADFAMILY";
    BADRESP: "EBADRESP";
    CONNREFUSED: "ECONNREFUSED";
    TIMEOUT: "ETIMEOUT";
    EOF: "EOF";
    FILE: "EFILE";
    NOMEM: "ENOMEM";
    DESTRUCTION: "EDESTRUCTION";
    BADSTR: "EBADSTR";
    BADFLAGS: "EBADFLAGS";
    NONAME: "ENONAME";
    BADHINTS: "EBADHINTS";
    NOTINITIALIZED: "ENOTINITIALIZED";
    CANCELLED: "ECANCELLED";
  };
  export default dns;
}

declare module "native:querystring" {
  import type { Buffer } from "native:buffer";
  export interface StringifyOptions {
    /** Encodes each key and value (querystring.escape by default). */
    encodeURIComponent?: ((str: string) => string) | undefined;
  }
  export interface ParseOptions {
    /** Pairs read at most (1000 by default; 0 or less for no limit). */
    maxKeys?: number | undefined;
    /** Decodes each escaped key and value (querystring.unescape by default). */
    decodeURIComponent?: ((str: string) => string) | undefined;
  }
  /** querystring.parse's result: a value, or an array of them for a repeated key. */
  export interface ParsedUrlQuery {
    [key: string]: string | string[] | undefined;
  }
  export interface ParsedUrlQueryInput {
    [key: string]: string | number | boolean | ReadonlyArray<string | number | boolean> | null | undefined;
  }
  export function stringify(obj?: ParsedUrlQueryInput, sep?: string, eq?: string, options?: StringifyOptions): string;
  export function parse(str: string, sep?: string, eq?: string, options?: ParseOptions): ParsedUrlQuery;
  export const encode: typeof stringify;
  export const decode: typeof parse;
  export function escape(str: string): string;
  export function unescape(str: string): string;
  export function unescapeBuffer(str: string, decodeSpaces?: boolean): Buffer;
  /** The module object; assigning `escape`/`unescape` changes stringify and parse, as in Node. */
  const querystring: {
    stringify: typeof stringify;
    parse: typeof parse;
    encode: typeof stringify;
    decode: typeof parse;
    escape: (str: string) => string;
    unescape: (str: string) => string;
    unescapeBuffer: typeof unescapeBuffer;
  };
  export default querystring;
}

declare module "native:url" {
  import type { ParsedUrlQuery, ParsedUrlQueryInput } from "native:querystring";
  export type { ParsedUrlQuery, ParsedUrlQueryInput };

  /** The legacy URL object of `url.parse` (fields Node sets to null when absent). */
  export class Url {
    protocol: string | null;
    slashes: boolean | null;
    auth: string | null;
    host: string | null;
    port: string | null;
    hostname: string | null;
    hash: string | null;
    search: string | null;
    query: string | null | ParsedUrlQuery;
    pathname: string | null;
    path: string | null;
    href: string;
    format(): string;
    resolve(relative: string): string;
  }

  export interface UrlObject {
    protocol?: string | null;
    slashes?: boolean | null;
    auth?: string | null;
    host?: string | null;
    port?: string | number | null;
    hostname?: string | null;
    hash?: string | null;
    search?: string | null;
    query?: string | null | ParsedUrlQueryInput;
    pathname?: string | null;
  }

  export class URLSearchParams {
    constructor(init?: string | Record<string, string> | string[][] | URLSearchParams);
    readonly size: number;
    append(name: string, value: string): void;
    delete(name: string, value?: string): void;
    get(name: string): string | null;
    getAll(name: string): string[];
    has(name: string, value?: string): boolean;
    set(name: string, value: string): void;
    sort(): void;
    forEach(callback: (value: string, name: string, params: URLSearchParams) => void): void;
    keys(): string[];
    values(): string[];
    entries(): string[][];
    toString(): string;
  }

  /** WHATWG URL. Its components are read-only here (no setters yet). */
  export class URL {
    constructor(input: string, base?: string | URL);
    static canParse(input: string, base?: string): boolean;
    readonly href: string;
    readonly origin: string;
    readonly protocol: string;
    readonly username: string;
    readonly password: string;
    readonly host: string;
    readonly hostname: string;
    readonly port: string;
    readonly pathname: string;
    readonly search: string;
    readonly hash: string;
    readonly searchParams: URLSearchParams;
    toString(): string;
    toJSON(): string;
  }

  export interface UrlHttpOptions {
    protocol: string;
    hostname: string;
    hash: string;
    search: string;
    pathname: string;
    path: string;
    href: string;
    port?: number;
    auth?: string;
  }

  /** The legacy URL with the query parsed into an object (`url.parse(text, true)`). */
  export interface UrlWithParsedQuery extends Url {
    query: ParsedUrlQuery;
  }
  /** The legacy URL with the query as text (`url.parse(text)`). */
  export interface UrlWithStringQuery extends Url {
    query: string | null;
  }
  export function parse(url: string): UrlWithStringQuery;
  export function parse(url: string, parseQueryString: false | undefined, slashesDenoteHost?: boolean): UrlWithStringQuery;
  export function parse(url: string, parseQueryString: true, slashesDenoteHost?: boolean): UrlWithParsedQuery;
  export function parse(url: string, parseQueryString: boolean, slashesDenoteHost?: boolean): Url;
  export function format(url: string | URL | Url | UrlObject): string;
  export function resolve(from: string, to: string): string;
  export function urlToHttpOptions(url: URL): UrlHttpOptions;
  export function fileURLToPath(url: string | URL): string;
  export function pathToFileURL(path: string): URL;

  const url: {
    parse: typeof parse;
    format: typeof format;
    resolve: typeof resolve;
    urlToHttpOptions: typeof urlToHttpOptions;
    fileURLToPath: typeof fileURLToPath;
    pathToFileURL: typeof pathToFileURL;
    URL: typeof URL;
    URLSearchParams: typeof URLSearchParams;
    Url: typeof Url;
  };
  export default url;
}

declare module "native:util" {
  export interface InspectOptions {
    /** Levels shown (2 by default); null for all. */
    depth?: number | null;
    breakLength?: number;
    compact?: number;
  }
  export function inspect(value: unknown, options?: InspectOptions): string;
  export function format(format?: unknown, ...args: unknown[]): string;
  /** Prints `SECTION pid: message` to stderr when NODE_DEBUG names the section. */
  export function debuglog(section: string): (...args: unknown[]) => void;
  export const debug: typeof debuglog;
  /** A function taking a Node-style callback as its last argument, as a Promise. */
  export function promisify<T = unknown>(fn: (...args: never[]) => void): (...args: unknown[]) => Promise<T>;
  /** @deprecated (DEP0060) Copies the source's own properties onto the target; use Object.assign(). */
  export function _extend<T, S>(target: T, source: S): T & S;
  /** The reverse of promisify: the result comes to a callback as `(error, result)`. */
  export function callbackify<Args extends unknown[], T>(fn: (...args: Args) => Promise<T>): (...args: [...Args, callback: (error: unknown, result: T) => void]) => void;
  /** `fn`, that warns once when it is called; one warning for all the functions of the same code. */
  export function deprecate<Args extends unknown[], T>(fn: (...args: Args) => T, message: string, code?: string): (...args: Args) => T;
  /** Whether both have the same class and the same contents, whatever the order of the keys. */
  export function isDeepStrictEqual(a: unknown, b: unknown): boolean;
  /** The text without the escape sequences of a terminal. */
  export function stripVTControlCharacters(text: string): string;
  export type StyleTextFormat =
    | "none" | "reset" | "bold" | "dim" | "italic" | "underline" | "blink" | "inverse" | "hidden" | "strikethrough" | "doubleunderline"
    | "black" | "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white"
    | "bgBlack" | "bgRed" | "bgGreen" | "bgYellow" | "bgBlue" | "bgMagenta" | "bgCyan" | "bgWhite" | "framed" | "overlined"
    | "gray" | "redBright" | "greenBright" | "yellowBright" | "blueBright" | "magentaBright" | "cyanBright" | "whiteBright"
    | "bgGray" | "bgRedBright" | "bgGreenBright" | "bgYellowBright" | "bgBlueBright" | "bgMagentaBright" | "bgCyanBright" | "bgWhiteBright"
    | "grey" | "blackBright" | "bgGrey" | "bgBlackBright" | "faint" | "crossedout" | "strikeThrough" | "crossedOut" | "conceal"
    | "swapColors" | "swapcolors" | "doubleUnderline";
  export interface StyleTextOptions {
    /** true (the default): the text comes plain when the stream is not a terminal with colors. */
    validateStream?: boolean;
    /** Where the text goes; process.stdout by default. */
    stream?: { readonly fd: number };
  }
  export function styleText(format: StyleTextFormat | readonly StyleTextFormat[], text: string, options?: StyleTextOptions): string;
  export type ParseArgsOption =
    | { type: "string"; short?: string; multiple?: false; default?: string }
    | { type: "string"; short?: string; multiple: true; default?: string[] }
    | { type: "boolean"; short?: string; multiple?: false; default?: boolean }
    | { type: "boolean"; short?: string; multiple: true; default?: boolean[] };
  export interface ParseArgsConfig {
    /** The arguments; those of the program by default. */
    args?: readonly string[];
    options?: Record<string, ParseArgsOption>;
    /** true (the default): an option that is not declared is an error. */
    strict?: boolean;
    /** false by default when `strict`. */
    allowPositionals?: boolean;
    /** `--no-name` sets a boolean option to false. */
    allowNegative?: boolean;
    tokens?: boolean;
  }
  type ParseArgsOne<O> = O extends { type: "string" } ? string : boolean;
  type ParseArgsKind<O> = O extends { multiple: true } ? ParseArgsOne<O>[] : ParseArgsOne<O>;
  type ParseArgsValue<O> = O extends { default: string | boolean | string[] | boolean[] } ? ParseArgsKind<O> : ParseArgsKind<O> | undefined;
  /** What each declared option gives; without `strict` any name may come, with a value of any kind. */
  export type ParseArgsValues<T> = T extends { strict: infer S }
    ? S extends true ? ParseArgsDeclared<T> : { [name: string]: string | boolean | (string | boolean)[] | undefined }
    : ParseArgsDeclared<T>;
  type ParseArgsDeclared<T> = T extends { options: infer O } ? { -readonly [K in keyof O]: ParseArgsValue<O[K]> } : {};
  export type ParseArgsToken =
    | { kind: "option"; index: number; name: string; rawName: string; value: string | undefined; inlineValue: boolean | undefined }
    | { kind: "positional"; index: number; value: string }
    | { kind: "option-terminator"; index: number };
  export function parseArgs<const T extends ParseArgsConfig>(config?: T): {
    values: ParseArgsValues<T>;
    positionals: string[];
  } & (T extends { tokens: true } ? { tokens: ParseArgsToken[] } : {});
  /** Questions about a value whose type is not known. */
  export const types: {
    isAnyArrayBuffer(value: unknown): value is ArrayBuffer;
    isArrayBuffer(value: unknown): value is ArrayBuffer;
    isArrayBufferView(value: unknown): value is ArrayBufferView;
    isDataView(value: unknown): value is DataView;
    isDate(value: unknown): value is Date;
    isMap(value: unknown): value is Map<unknown, unknown>;
    isNativeError(value: unknown): value is Error;
    isPromise(value: unknown): value is Promise<unknown>;
    isRegExp(value: unknown): value is RegExp;
    isSet(value: unknown): value is Set<unknown>;
    isTypedArray(value: unknown): value is ArrayBufferView;
    isUint8Array(value: unknown): value is Uint8Array;
  };
  export { TextEncoder, TextDecoder };
  const util: {
    inspect: typeof inspect;
    format: typeof format;
    debuglog: typeof debuglog;
    promisify: typeof promisify;
    _extend: typeof _extend;
  };
  export default util;
}

/** Node's path.posix (byte strings, '/' and ':'); `path.win32` is not provided. */
declare module "native:path" {
  export interface ParsedPath {
    root: string;
    dir: string;
    base: string;
    ext: string;
    name: string;
  }
  export interface FormatInputPathObject {
    root?: string;
    dir?: string;
    base?: string;
    ext?: string;
    name?: string;
  }
  export interface PlatformPath {
    readonly sep: "/";
    readonly delimiter: ":";
    resolve(...paths: string[]): string;
    normalize(path: string): string;
    isAbsolute(path: string): boolean;
    join(...paths: string[]): string;
    relative(from: string, to: string): string;
    toNamespacedPath(path: string): string;
    dirname(path: string): string;
    basename(path: string, suffix?: string): string;
    extname(path: string): string;
    parse(path: string): ParsedPath;
    format(pathObject: FormatInputPathObject): string;
    readonly posix: PlatformPath;
  }
  export const sep: "/";
  export const delimiter: ":";
  export function resolve(...paths: string[]): string;
  export function normalize(path: string): string;
  export function isAbsolute(path: string): boolean;
  export function join(...paths: string[]): string;
  export function relative(from: string, to: string): string;
  export function toNamespacedPath(path: string): string;
  export function dirname(path: string): string;
  export function basename(path: string, suffix?: string): string;
  export function extname(path: string): string;
  export function parse(path: string): ParsedPath;
  export function format(pathObject: FormatInputPathObject): string;
  export const posix: PlatformPath;
  const path: PlatformPath;
  export default path;
}

/**
 * Node's fs: synchronous calls, callback forms (the callback comes on a later
 * turn of the loop) and ReadStream/WriteStream. Paths and contents are byte
 * strings. Not provided: fs.promises, watch, symlink/link/chown/utimes and bigint
 * stats. `chmod` and the Stats dates (`atime`, `mtime`, `ctime`, `birthtime`) are.
 */
declare module "native:fs" {
  import type { Buffer, BufferEncoding } from "native:buffer";
  import { Readable, Writable } from "native:stream";
  export type PathLike = string | Buffer;
  export type OpenMode = number | string;
  export type Mode = number | string;
  export interface ErrnoException extends Error {
    errno?: number;
    code?: string;
    path?: string;
    dest?: string;
    syscall?: string;
  }
  export class Stats {
    dev: number;
    ino: number;
    mode: number;
    nlink: number;
    uid: number;
    gid: number;
    rdev: number;
    size: number;
    blksize: number;
    blocks: number;
    atimeMs: number;
    mtimeMs: number;
    ctimeMs: number;
    birthtimeMs: number;
    /** The `*Ms` number rounded to a whole millisecond, as a Date (made on first read, then the same object). */
    get atime(): import("native:date").Date;
    get mtime(): import("native:date").Date;
    get ctime(): import("native:date").Date;
    /** Linux keeps no birth time in stat: there it is the ctime. */
    get birthtime(): import("native:date").Date;
    isFile(): boolean;
    isDirectory(): boolean;
    isSymbolicLink(): boolean;
    isFIFO(): boolean;
    isSocket(): boolean;
    isCharacterDevice(): boolean;
    isBlockDevice(): boolean;
  }
  export class Dirent {
    name: string;
    parentPath: string;
    path: string;
    isFile(): boolean;
    isDirectory(): boolean;
    isSymbolicLink(): boolean;
    isFIFO(): boolean;
    isSocket(): boolean;
    isCharacterDevice(): boolean;
    isBlockDevice(): boolean;
  }
  export interface StatSyncOptions {
    throwIfNoEntry?: boolean;
  }
  export interface MakeDirectoryOptions {
    recursive?: boolean;
    mode?: Mode;
  }
  export interface RmOptions {
    force?: boolean;
    maxRetries?: number;
    recursive?: boolean;
    retryDelay?: number;
  }
  export interface RmDirOptions {
    maxRetries?: number;
    recursive?: boolean;
    retryDelay?: number;
  }
  export type WriteFileOptions = { encoding?: BufferEncoding | null; mode?: Mode; flag?: string } | BufferEncoding | null;
  export interface ReadStreamOptions {
    flags?: string;
    encoding?: BufferEncoding;
    fd?: number;
    mode?: number;
    autoClose?: boolean;
    emitClose?: boolean;
    start?: number;
    end?: number;
    highWaterMark?: number;
  }
  export interface WriteStreamOptions {
    flags?: string;
    encoding?: BufferEncoding;
    fd?: number;
    mode?: number;
    autoClose?: boolean;
    emitClose?: boolean;
    start?: number;
    highWaterMark?: number;
  }
  export class ReadStream extends Readable {
    bytesRead: number;
    path: string;
    pending: boolean;
    fd: number | null;
    close(callback?: (error?: ErrnoException | null) => void): void;
  }
  export class WriteStream extends Writable {
    bytesWritten: number;
    path: string;
    pending: boolean;
    fd: number | null;
    close(callback?: (error?: ErrnoException | null) => void): void;
  }
  /** A folder opened by `opendir`. Its names are read when it opens; `for await` closes it. */
  export class Dir {
    readonly path: string;
    readSync(): Dirent | null;
    read(): Promise<Dirent | null>;
    read(callback: (error: ErrnoException | null, entry: Dirent | null) => void): void;
    closeSync(): void;
    close(): Promise<void>;
    close(callback: (error?: ErrnoException | null) => void): void;
    entries(): AsyncIterableIterator<Dirent>;
    [Symbol.asyncIterator](): AsyncIterableIterator<Dirent>;
  }
  export interface OpenDirOptions {
    recursive?: boolean;
  }
  export interface CopyOptions {
    /** Copies what a link points to, and not the link. */
    dereference?: boolean;
    /** With `force: false`, what is already there is an error. */
    errorOnExist?: boolean;
    /** Copies only what gives true; a folder left out leaves out what is in it. */
    filter?: (source: string, destination: string) => boolean;
    force?: boolean;
    mode?: number;
    recursive?: boolean;
    /** Keeps the target of a link as it is written. */
    verbatimSymlinks?: boolean;
  }
  export interface ReadPlace {
    offset?: number;
    length?: number;
    position?: number | null;
  }
  /** Counts only in Windows, where a link is to a file or to a folder. */
  export type SymlinkType = "dir" | "file";
  type Done = (error: ErrnoException | null) => void;
  export const constants: {
    readonly F_OK: number;
    readonly R_OK: number;
    readonly W_OK: number;
    readonly X_OK: number;
    readonly O_RDONLY: number;
    readonly O_WRONLY: number;
    readonly O_RDWR: number;
    readonly O_CREAT: number;
    readonly O_EXCL: number;
    readonly O_TRUNC: number;
    readonly O_APPEND: number;
    readonly O_SYNC: number;
    readonly COPYFILE_EXCL: number;
    readonly COPYFILE_FICLONE: number;
    /** Always fails with ENOSYS: no copy that only shares the blocks. */
    readonly COPYFILE_FICLONE_FORCE: number;
    readonly S_IFMT: number;
    readonly S_IFREG: number;
    readonly S_IFDIR: number;
    readonly S_IFLNK: number;
    /** Permission bits of the mode: owner, group, other (POSIX values, the same on macOS and Linux). */
    readonly S_IRWXU: number;
    readonly S_IRUSR: number;
    readonly S_IWUSR: number;
    readonly S_IXUSR: number;
    readonly S_IRWXG: number;
    readonly S_IRGRP: number;
    readonly S_IWGRP: number;
    readonly S_IXGRP: number;
    readonly S_IRWXO: number;
    readonly S_IROTH: number;
    readonly S_IWOTH: number;
    readonly S_IXOTH: number;
  };
  export function accessSync(path: PathLike, mode?: number): void;
  export function access(path: PathLike, callback: Done): void;
  export function access(path: PathLike, mode: number | undefined, callback: Done): void;
  export function exists(path: PathLike, callback: (exists: boolean) => void): void;
  export function copyFileSync(src: PathLike, dest: PathLike, mode?: number): void;
  export function copyFile(src: PathLike, dest: PathLike, callback: Done): void;
  export function copyFile(src: PathLike, dest: PathLike, mode: number, callback: Done): void;
  export function cpSync(source: string, destination: string, options?: CopyOptions): void;
  export function cp(source: string, destination: string, callback: Done): void;
  export function cp(source: string, destination: string, options: CopyOptions, callback: Done): void;
  export function mkdtempSync(prefix: string): string;
  export function mkdtemp(prefix: string, callback: (error: ErrnoException | null, folder: string) => void): void;
  export function opendirSync(path: PathLike, options?: OpenDirOptions): Dir;
  export function opendir(path: PathLike, callback: (error: ErrnoException | null, dir: Dir) => void): void;
  export function opendir(path: PathLike, options: OpenDirOptions, callback: (error: ErrnoException | null, dir: Dir) => void): void;
  export function symlinkSync(target: PathLike, path: PathLike, type?: SymlinkType | null): void;
  export function symlink(target: PathLike, path: PathLike, callback: Done): void;
  export function symlink(target: PathLike, path: PathLike, type: SymlinkType | null | undefined, callback: Done): void;
  export function linkSync(existingPath: PathLike, newPath: PathLike): void;
  export function link(existingPath: PathLike, newPath: PathLike, callback: Done): void;
  export function readlinkSync(path: PathLike): string;
  export function readlink(path: PathLike, callback: (error: ErrnoException | null, target: string) => void): void;
  /** The path as the system knows it (Node's `realpathSync.native`). */
  export function realpathSync(path: PathLike): string;
  export function realpath(path: PathLike, callback: (error: ErrnoException | null, path: string) => void): void;
  export function readvSync(fd: number, buffers: readonly Uint8Array[], position?: number | null): number;
  export function readv<T extends readonly Uint8Array[]>(fd: number, buffers: T, callback: (error: ErrnoException | null, bytesRead: number, buffers: T) => void): void;
  export function readv<T extends readonly Uint8Array[]>(fd: number, buffers: T, position: number | null, callback: (error: ErrnoException | null, bytesRead: number, buffers: T) => void): void;
  export function writevSync(fd: number, buffers: readonly Uint8Array[], position?: number | null): number;
  export function writev<T extends readonly Uint8Array[]>(fd: number, buffers: T, callback: (error: ErrnoException | null, bytesWritten: number, buffers: T) => void): void;
  export function writev<T extends readonly Uint8Array[]>(fd: number, buffers: T, position: number | null, callback: (error: ErrnoException | null, bytesWritten: number, buffers: T) => void): void;
  export function read<T extends Uint8Array>(fd: number, buffer: T, callback: (error: ErrnoException | null, bytesRead: number, buffer: T) => void): void;
  export function read<T extends Uint8Array>(fd: number, buffer: T, options: ReadPlace, callback: (error: ErrnoException | null, bytesRead: number, buffer: T) => void): void;
  export function read<T extends Uint8Array>(fd: number, buffer: T, offset: number, length: number, position: number | null, callback: (error: ErrnoException | null, bytesRead: number, buffer: T) => void): void;
  export function write<T extends string | Uint8Array>(fd: number, data: T, callback: (error: ErrnoException | null, written: number, data: T) => void): void;
  /** `place` is the offset in a buffer, and the position in the file for a text. */
  export function write<T extends string | Uint8Array>(fd: number, data: T, place: number | null | undefined, callback: (error: ErrnoException | null, written: number, data: T) => void): void;
  export function write(fd: number, string: string, position: number | null | undefined, encoding: BufferEncoding, callback: (error: ErrnoException | null, written: number, string: string) => void): void;
  export function write<T extends Uint8Array>(fd: number, buffer: T, offset: number | null | undefined, length: number | null | undefined, callback: (error: ErrnoException | null, written: number, buffer: T) => void): void;
  export function write<T extends Uint8Array>(fd: number, buffer: T, offset: number | null | undefined, length: number | null | undefined, position: number | null | undefined, callback: (error: ErrnoException | null, written: number, buffer: T) => void): void;
  export function fsync(fd: number, callback: Done): void;
  export function ftruncate(fd: number, callback: Done): void;
  export function ftruncate(fd: number, len: number | undefined, callback: Done): void;
  export function truncate(path: PathLike, callback: Done): void;
  export function truncate(path: PathLike, len: number | undefined, callback: Done): void;
  export function existsSync(path: PathLike): boolean;
  export function statSync(path: PathLike, options: StatSyncOptions & { throwIfNoEntry: false }): Stats | undefined;
  export function statSync(path: PathLike, options?: StatSyncOptions): Stats;
  export function lstatSync(path: PathLike, options: StatSyncOptions & { throwIfNoEntry: false }): Stats | undefined;
  export function lstatSync(path: PathLike, options?: StatSyncOptions): Stats;
  export function fstatSync(fd: number): Stats;
  export function openSync(path: PathLike, flags?: OpenMode, mode?: Mode | null): number;
  export function closeSync(fd: number): void;
  export function readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number;
  export function readSync(fd: number, buffer: Uint8Array, options?: { offset?: number; length?: number; position?: number | null }): number;
  export function writeSync(fd: number, buffer: Uint8Array, offset?: number | null, length?: number | null, position?: number | null): number;
  export function writeSync(fd: number, string: string, position?: number | null, encoding?: BufferEncoding | null): number;
  export function ftruncateSync(fd: number, len?: number): void;
  export function truncateSync(path: PathLike, len?: number): void;
  export function fsyncSync(fd: number): void;
  export function readFileSync(path: PathLike | number, options?: { encoding?: null; flag?: string } | null): Buffer;
  export function readFileSync(path: PathLike | number, options: { encoding: BufferEncoding; flag?: string } | BufferEncoding): string;
  export function readFileSync(path: PathLike | number, options?: { encoding?: BufferEncoding | null; flag?: string } | BufferEncoding | null): string | Buffer;
  export function writeFileSync(file: PathLike | number, data: string | Uint8Array, options?: WriteFileOptions): void;
  export function appendFileSync(file: PathLike | number, data: string | Uint8Array, options?: WriteFileOptions): void;
  export function mkdirSync(path: PathLike, options: MakeDirectoryOptions & { recursive: true }): string | undefined;
  export function mkdirSync(path: PathLike, options?: Mode | (MakeDirectoryOptions & { recursive?: false }) | null): void;
  export function mkdirSync(path: PathLike, options?: Mode | MakeDirectoryOptions | null): string | undefined;
  export function readdirSync(path: PathLike, options: { encoding?: BufferEncoding | null; withFileTypes: true }): Dirent[];
  export function readdirSync(path: PathLike, options?: { encoding?: BufferEncoding | null; withFileTypes?: false } | BufferEncoding | null): string[];
  /** chmod(2): `mode` is a number or an octal string ("755"). */
  export function chmodSync(path: PathLike, mode: Mode): void;
  export function unlinkSync(path: PathLike): void;
  export function rmdirSync(path: PathLike, options?: RmDirOptions): void;
  export function rmSync(path: PathLike, options?: RmOptions): void;
  export function renameSync(oldPath: PathLike, newPath: PathLike): void;
  export function readFile(path: PathLike | number, callback: (error: ErrnoException | null, data: Buffer) => void): void;
  export function readFile(path: PathLike | number, options: { encoding: BufferEncoding; flag?: string } | BufferEncoding, callback: (error: ErrnoException | null, data: string) => void): void;
  export function writeFile(file: PathLike | number, data: string | Uint8Array, callback: (error: ErrnoException | null) => void): void;
  export function writeFile(file: PathLike | number, data: string | Uint8Array, options: WriteFileOptions, callback: (error: ErrnoException | null) => void): void;
  export function appendFile(file: PathLike | number, data: string | Uint8Array, callback: (error: ErrnoException | null) => void): void;
  export function appendFile(file: PathLike | number, data: string | Uint8Array, options: WriteFileOptions, callback: (error: ErrnoException | null) => void): void;
  export function stat(path: PathLike, callback: (error: ErrnoException | null, stats: Stats) => void): void;
  export function lstat(path: PathLike, callback: (error: ErrnoException | null, stats: Stats) => void): void;
  export function fstat(fd: number, callback: (error: ErrnoException | null, stats: Stats) => void): void;
  export function mkdir(path: PathLike, callback: (error: ErrnoException | null) => void): void;
  export function mkdir(path: PathLike, options: Mode | MakeDirectoryOptions | null, callback: (error: ErrnoException | null, path?: string) => void): void;
  export function readdir(path: PathLike, callback: (error: ErrnoException | null, files: string[]) => void): void;
  export function chmod(path: PathLike, mode: Mode, callback: (error: ErrnoException | null) => void): void;
  export function unlink(path: PathLike, callback: (error: ErrnoException | null) => void): void;
  export function rmdir(path: PathLike, callback: (error: ErrnoException | null) => void): void;
  export function rm(path: PathLike, callback: (error: ErrnoException | null) => void): void;
  export function rm(path: PathLike, options: RmOptions, callback: (error: ErrnoException | null) => void): void;
  export function rename(oldPath: PathLike, newPath: PathLike, callback: (error: ErrnoException | null) => void): void;
  export function open(path: PathLike, flags: OpenMode, callback: (error: ErrnoException | null, fd: number) => void): void;
  export function open(path: PathLike, callback: (error: ErrnoException | null, fd: number) => void): void;
  export function close(fd: number, callback?: (error: ErrnoException | null) => void): void;
  export function createReadStream(path: PathLike, options?: BufferEncoding | ReadStreamOptions): ReadStream;
  export function createWriteStream(path: PathLike, options?: BufferEncoding | WriteStreamOptions): WriteStream;
  const fs: {
    constants: typeof constants;
    Stats: typeof Stats;
    Dirent: typeof Dirent;
    Dir: typeof Dir;
    access: typeof access;
    accessSync: typeof accessSync;
    exists: typeof exists;
    copyFile: typeof copyFile;
    copyFileSync: typeof copyFileSync;
    cp: typeof cp;
    cpSync: typeof cpSync;
    mkdtemp: typeof mkdtemp;
    mkdtempSync: typeof mkdtempSync;
    opendir: typeof opendir;
    opendirSync: typeof opendirSync;
    symlink: typeof symlink;
    symlinkSync: typeof symlinkSync;
    link: typeof link;
    linkSync: typeof linkSync;
    readlink: typeof readlink;
    readlinkSync: typeof readlinkSync;
    realpath: typeof realpath;
    realpathSync: typeof realpathSync;
    readv: typeof readv;
    readvSync: typeof readvSync;
    writev: typeof writev;
    writevSync: typeof writevSync;
    read: typeof read;
    write: typeof write;
    fsync: typeof fsync;
    ftruncate: typeof ftruncate;
    truncate: typeof truncate;
    ReadStream: typeof ReadStream;
    WriteStream: typeof WriteStream;
    existsSync: typeof existsSync;
    statSync: typeof statSync;
    lstatSync: typeof lstatSync;
    fstatSync: typeof fstatSync;
    openSync: typeof openSync;
    closeSync: typeof closeSync;
    readSync: typeof readSync;
    writeSync: typeof writeSync;
    ftruncateSync: typeof ftruncateSync;
    truncateSync: typeof truncateSync;
    fsyncSync: typeof fsyncSync;
    readFileSync: typeof readFileSync;
    writeFileSync: typeof writeFileSync;
    appendFileSync: typeof appendFileSync;
    mkdirSync: typeof mkdirSync;
    readdirSync: typeof readdirSync;
    chmodSync: typeof chmodSync;
    unlinkSync: typeof unlinkSync;
    rmdirSync: typeof rmdirSync;
    rmSync: typeof rmSync;
    renameSync: typeof renameSync;
    readFile: typeof readFile;
    writeFile: typeof writeFile;
    appendFile: typeof appendFile;
    stat: typeof stat;
    lstat: typeof lstat;
    fstat: typeof fstat;
    mkdir: typeof mkdir;
    readdir: typeof readdir;
    chmod: typeof chmod;
    unlink: typeof unlink;
    rmdir: typeof rmdir;
    rm: typeof rm;
    rename: typeof rename;
    open: typeof open;
    close: typeof close;
    createReadStream: typeof createReadStream;
    createWriteStream: typeof createWriteStream;
  };
  export default fs;
}

/**
 * Node's child_process: spawn/exec/execFile (the child's pipes are net.Socket
 * over AF_UNIX pairs), the synchronous spawnSync/execSync/execFileSync, and fork
 * with the 'json' IPC channel. macOS; the other targets throw.
 */
declare module "native:child_process" {
  import type { Buffer, BufferEncoding } from "native:buffer";
  import type { Socket } from "native:net";
  import { EventEmitter } from "native:events";
  export type StdioMode = "pipe" | "inherit" | "ignore" | "overlapped" | "ipc" | number | null | undefined;
  export type StdioOptions = "pipe" | "inherit" | "ignore" | "overlapped" | StdioMode[];
  export interface SpawnOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    argv0?: string;
    stdio?: StdioOptions;
    shell?: boolean | string;
    detached?: boolean;
    windowsHide?: boolean;
    timeout?: number;
    killSignal?: string | number;
  }
  export interface SpawnSyncOptions extends SpawnOptions {
    input?: string | Uint8Array;
    encoding?: BufferEncoding | "buffer" | null;
    maxBuffer?: number;
  }
  export interface ExecOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    encoding?: BufferEncoding | "buffer" | null;
    shell?: string;
    timeout?: number;
    maxBuffer?: number;
    killSignal?: string | number;
    windowsHide?: boolean;
  }
  export interface ExecFileOptions extends ExecOptions {
    shell?: string;
  }
  export interface ExecSyncOptions extends SpawnSyncOptions {}
  export interface ForkOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    execPath?: string;
    execArgv?: string[];
    silent?: boolean;
    stdio?: StdioOptions;
    argv0?: string;
  }
  /** The IPC channel object (Node's Control). */
  export interface Channel {
    ref(): void;
    unref(): void;
  }
  export interface ExecException extends Error {
    cmd?: string;
    killed?: boolean;
    code?: number | string;
    signal?: string | null;
  }
  export interface SpawnSyncReturns<T> {
    pid: number;
    output: (T | null)[] | null;
    stdout: T;
    stderr: T;
    status: number | null;
    signal: string | null;
    error?: Error;
  }
  export class ChildProcess extends EventEmitter {
    readonly pid: number | undefined;
    readonly stdin: Socket | null;
    readonly stdout: Socket | null;
    readonly stderr: Socket | null;
    readonly stdio: (Socket | null)[];
    readonly exitCode: number | null;
    readonly signalCode: string | null;
    readonly killed: boolean;
    readonly connected: boolean;
    readonly spawnfile: string | null;
    readonly spawnargs: string[];
    readonly channel: Channel | null;
    send(message: unknown, callback?: (error: Error | null) => void): boolean;
    send(message: unknown, sendHandle: unknown, callback?: (error: Error | null) => void): boolean;
    send(message: unknown, sendHandle: unknown, options: unknown, callback?: (error: Error | null) => void): boolean;
    disconnect(): void;
    kill(signal?: string | number): boolean;
    ref(): void;
    unref(): void;
  }
  export function fork(modulePath: string, options?: ForkOptions): ChildProcess;
  export function fork(modulePath: string, args?: readonly string[], options?: ForkOptions): ChildProcess;
  export function spawn(command: string, options?: SpawnOptions): ChildProcess;
  export function spawn(command: string, args: readonly string[], options?: SpawnOptions): ChildProcess;
  export function exec(command: string, callback?: (error: ExecException | null, stdout: string, stderr: string) => void): ChildProcess;
  export function exec(command: string, options: ExecOptions & { encoding: "buffer" | null }, callback?: (error: ExecException | null, stdout: Buffer, stderr: Buffer) => void): ChildProcess;
  export function exec(command: string, options: ExecOptions, callback?: (error: ExecException | null, stdout: string, stderr: string) => void): ChildProcess;
  export function execFile(file: string, callback?: (error: ExecException | null, stdout: string, stderr: string) => void): ChildProcess;
  export function execFile(file: string, args: readonly string[], callback?: (error: ExecException | null, stdout: string, stderr: string) => void): ChildProcess;
  export function execFile(file: string, args: readonly string[], options: ExecFileOptions, callback?: (error: ExecException | null, stdout: string, stderr: string) => void): ChildProcess;
  export function execFile(file: string, options: ExecFileOptions, callback?: (error: ExecException | null, stdout: string, stderr: string) => void): ChildProcess;
  export function spawnSync(command: string, options: SpawnSyncOptions & { encoding: BufferEncoding }): SpawnSyncReturns<string>;
  export function spawnSync(command: string, args: readonly string[], options: SpawnSyncOptions & { encoding: BufferEncoding }): SpawnSyncReturns<string>;
  export function spawnSync(command: string, options?: SpawnSyncOptions): SpawnSyncReturns<Buffer>;
  export function spawnSync(command: string, args?: readonly string[], options?: SpawnSyncOptions): SpawnSyncReturns<Buffer>;
  export function execSync(command: string, options: ExecSyncOptions & { encoding: BufferEncoding }): string;
  export function execSync(command: string, options?: ExecSyncOptions): Buffer;
  export function execFileSync(file: string, options: ExecSyncOptions & { encoding: BufferEncoding }): string;
  export function execFileSync(file: string, args: readonly string[], options: ExecSyncOptions & { encoding: BufferEncoding }): string;
  export function execFileSync(file: string, args?: readonly string[], options?: ExecSyncOptions): Buffer;
  const child_process: {
    ChildProcess: typeof ChildProcess;
    fork: typeof fork;
    spawn: typeof spawn;
    exec: typeof exec;
    execFile: typeof execFile;
    spawnSync: typeof spawnSync;
    execSync: typeof execSync;
    execFileSync: typeof execFileSync;
  };
  export default child_process;
}

/** Node's os in the parts the programs use; the other targets throw on uname/hostname. */
declare module "native:os" {
  export const EOL: string;
  export const devNull: string;
  export function endianness(): "BE" | "LE";
  export function platform(): string;
  export function type(): string;
  export function arch(): string;
  export function release(): string;
  export function hostname(): string;
  export function tmpdir(): string;
  export function homedir(): string;
  /** A processor, with the time it spent since the system started, in milliseconds. */
  export interface CpuInfo {
    /** `unknown` when the system does not say: Linux on arm64. */
    model: string;
    /** Megahertz; 0 when the system does not say: Apple's processors, virtual machines on arm64. */
    speed: number;
    times: { user: number; nice: number; sys: number; idle: number; irq: number };
  }
  export interface NetworkInterfaceInfo {
    address: string;
    netmask: string;
    family: "IPv4" | "IPv6";
    /** `00:00:00:00:00:00` when the interface has none. */
    mac: string;
    /** Only this computer reaches it, as `lo`. */
    internal: boolean;
    /** `192.168.0.10/24`, or null when the mask is not one of those. */
    cidr: string | null;
    /** Only in IPv6. */
    scopeid?: number;
  }
  /** Seconds since the system started. This one and the ones below: macOS and Linux. */
  export function uptime(): number;
  export function cpus(): CpuInfo[];
  /** The averages of 1, 5 and 15 minutes. */
  export function loadavg(): number[];
  /** Bytes. */
  export function totalmem(): number;
  /** Bytes. Linux counts the caches it can give back; macOS only the pages nobody uses. */
  export function freemem(): number;
  /** The addresses of each interface that works. */
  export function networkInterfaces(): Record<string, NetworkInterfaceInfo[]>;
  const os: {
    EOL: string;
    devNull: string;
    endianness: typeof endianness;
    platform: typeof platform;
    type: typeof type;
    arch: typeof arch;
    release: typeof release;
    hostname: typeof hostname;
    tmpdir: typeof tmpdir;
    homedir: typeof homedir;
    uptime: typeof uptime;
    cpus: typeof cpus;
    loadavg: typeof loadavg;
    totalmem: typeof totalmem;
    freemem: typeof freemem;
    networkInterfaces: typeof networkInterfaces;
  };
  export default os;
}

declare module "native:threads" {
  export interface TaskOptions {
    /** Rejects the promise at once when it aborts; what no thread began yet is not done. */
    signal?: AbortSignal;
  }

  export interface ParallelOptions extends TaskOptions {
    /** At most this many threads at a time; without it, one for each core. A core never has more than one. */
    threads?: number;
  }

  /**
   * Runs `task` in another thread; the promise has what it returns, or its error.
   * The task takes a copy of the variables it reads: plain objects, arrays,
   * strings, numbers, booleans and errors.
   */
  export function background<T>(task: () => T, options?: TaskOptions): Promise<T>;

  /** Calls `task` for each item, in all the cores; the results come in the order of the items. */
  export function parallel<T, R>(items: readonly T[], task: (item: T, index: number) => R, options?: ParallelOptions): Promise<R[]>;

  export interface Worker<M, R> {
    /** The promise has what the worker's function returns for this message. */
    send(message: M): Promise<R>;
    /** After what was sent is answered, the thread ends its work. */
    close(): void;
  }

  /**
   * A thread that keeps its own state: `setup` runs once in it and returns the
   * function that receives the messages, one at a time, in order.
   */
  export function worker<M, R>(setup: () => (message: M) => R): Worker<M, R>;
}

declare module "native:string" {
  /** `value.length`: UTF-16 code units, as in JavaScript. */
  export function stringLength(value: string): number;
  /** Code unit at `index`; NaN when the index falls outside the string. */
  export function stringCharCodeAt(value: string, index: number): number;
  /** `value.slice(start, end)`. */
  export function stringSlice(value: string, start: number, end: number): string;
  /** The character of a code unit (or code point) `code`; `+` joins the two halves of a surrogate pair. */
  export function stringFromCharCode(code: number): string;
  /** A text of one raw byte (0-255), what `byteAt` reads: for binary data and UTF-8 put together byte by byte. */
  export function stringFromByte(byte: number): string;
}

declare module "native:events" {
  export type EventName = string | symbol;
  /** Any listener: Node passes whatever was emitted (`@types/node` uses any[]). */
  export type Listener = (...args: never[]) => void;

  export class EventEmitter {
    /** Node's events.captureRejections: a listener's rejected promise reaches the emitter. */
    static captureRejections: boolean;
    /** The class itself (`require("events").EventEmitter`). */
    static EventEmitter: typeof EventEmitter;
    static defaultMaxListeners: number;
    static listenerCount(emitter: EventEmitter, eventName: EventName): number;
    static once(emitter: EventEmitter, eventName: EventName): Promise<unknown[]>;

    constructor(options?: { captureRejections?: boolean });
    addListener(eventName: EventName, listener: Listener): this;
    on(eventName: EventName, listener: Listener): this;
    once(eventName: EventName, listener: Listener): this;
    prependListener(eventName: EventName, listener: Listener): this;
    prependOnceListener(eventName: EventName, listener: Listener): this;
    removeListener(eventName: EventName, listener: Listener): this;
    off(eventName: EventName, listener: Listener): this;
    removeAllListeners(eventName?: EventName): this;
    emit(eventName: EventName, ...args: unknown[]): boolean;
    eventNames(): EventName[];
    listenerCount(eventName: EventName, listener?: Listener): number;
    listeners(eventName: EventName): Listener[];
    rawListeners(eventName: EventName): Listener[];
    getMaxListeners(): number;
    setMaxListeners(n: number): this;
  }

  export function once(emitter: EventEmitter, eventName: EventName): Promise<unknown[]>;
  export function on(
    emitter: EventEmitter,
    eventName: EventName,
  ): AsyncIterableIterator<unknown[]>;
  export function listenerCount(emitter: EventEmitter, eventName: EventName): number;
  export function getEventListeners(emitter: EventEmitter, eventName: EventName): Listener[];
  /** An EventTarget's listeners of `type`, in order (functions or handleEvent objects). */
  export function getEventListeners(target: EventTarget, type: string): EventListenerOrEventListenerObject[];
  export { EventEmitter as default };
}

declare module "native:buffer" {
  type LowercaseBufferEncoding =
    | "ascii"
    | "utf8"
    | "utf-8"
    | "utf16le"
    | "utf-16le"
    | "ucs2"
    | "ucs-2"
    | "base64"
    | "base64url"
    | "latin1"
    | "binary"
    | "hex";
  /** Encoding names are case-insensitive at run time ("UTF-8" is utf8); the all-caps spelling is typed too. */
  export type BufferEncoding = LowercaseBufferEncoding | Uppercase<LowercaseBufferEncoding>;
  export type Encoding = BufferEncoding;
  export type BinaryLike = string | ArrayBuffer | ArrayBufferView;
  export type BufferSource = ArrayBuffer | ArrayBufferView | Buffer;
  export type BufferLike = string | readonly number[] | ArrayBuffer | ArrayBufferView | Buffer;

  export class Buffer extends Uint8Array {
    static readonly poolSize: number;

    static alloc(size: number, fill?: string | number | Uint8Array, encoding?: BufferEncoding): Buffer;
    static allocUnsafe(size: number): Buffer;
    static allocUnsafeSlow(size: number): Buffer;
    static byteLength(value: string | ArrayBuffer | ArrayBufferView, encoding?: BufferEncoding): number;
    static compare(a: Uint8Array, b: Uint8Array): number;
    static concat(list: readonly Uint8Array[], totalLength?: number): Buffer;
    static from(arrayBuffer: ArrayBuffer, byteOffset?: number, length?: number): Buffer;
    static from(data: readonly number[]): Buffer;
    static from(data: Uint8Array): Buffer;
    static from(object: { valueOf(): string | Uint8Array | ArrayBuffer }): Buffer;
    static from(string: string, encoding?: BufferEncoding): Buffer;
    static isBuffer(value: unknown): value is Buffer;
    static isEncoding(encoding: string): encoding is BufferEncoding;

    readonly parent: ArrayBuffer;
    write(string: string, encoding?: BufferEncoding): number;
    write(string: string, offset: number, encoding?: BufferEncoding): number;
    write(string: string, offset: number, length: number, encoding?: BufferEncoding): number;
    toString(encoding?: BufferEncoding, start?: number, end?: number): string;
    toJSON(): { type: "Buffer"; data: number[] };
    equals(otherBuffer: Uint8Array): boolean;
    compare(
      target: Uint8Array,
      targetStart?: number,
      targetEnd?: number,
      sourceStart?: number,
      sourceEnd?: number,
    ): number;
    copy(target: Uint8Array, targetStart?: number, sourceStart?: number, sourceEnd?: number): number;
    fill(value: string | Uint8Array | number, offset?: number, end?: number, encoding?: BufferEncoding): this;
    fill(value: string | Uint8Array | number, offset: number, encoding: BufferEncoding): this;
    fill(value: string | Uint8Array | number, encoding: BufferEncoding): this;
    includes(value: string | number | Uint8Array, byteOffset?: number, encoding?: BufferEncoding): boolean;
    includes(value: string | number | Uint8Array, encoding: BufferEncoding): boolean;
    indexOf(value: string | number | Uint8Array, byteOffset?: number, encoding?: BufferEncoding): number;
    indexOf(value: string | number | Uint8Array, encoding: BufferEncoding): number;
    lastIndexOf(value: string | number | Uint8Array, byteOffset?: number, encoding?: BufferEncoding): number;
    lastIndexOf(value: string | number | Uint8Array, encoding: BufferEncoding): number;
    slice(start?: number, end?: number): Buffer;
    subarray(start?: number, end?: number): Buffer;
    swap16(): Buffer;
    swap32(): Buffer;
    swap64(): Buffer;

    readIntBE(offset: number, byteLength: number): number;
    readIntLE(offset: number, byteLength: number): number;
    readUIntBE(offset: number, byteLength: number): number;
    readUIntLE(offset: number, byteLength: number): number;
    readUintBE(offset: number, byteLength: number): number;
    readUintLE(offset: number, byteLength: number): number;
    readUint8(offset?: number): number;
    readUint16BE(offset?: number): number;
    readUint16LE(offset?: number): number;
    readUint32BE(offset?: number): number;
    readUint32LE(offset?: number): number;
    writeIntBE(value: number, offset: number, byteLength: number): number;
    writeIntLE(value: number, offset: number, byteLength: number): number;
    writeUIntBE(value: number, offset: number, byteLength: number): number;
    writeUIntLE(value: number, offset: number, byteLength: number): number;
    writeUint8(value: number, offset?: number): number;
    writeUint16BE(value: number, offset?: number): number;
    writeUint16LE(value: number, offset?: number): number;
    writeUint32BE(value: number, offset?: number): number;
    writeUint32LE(value: number, offset?: number): number;
    readInt8(offset?: number): number;
    readInt16BE(offset?: number): number;
    readInt16LE(offset?: number): number;
    readInt32BE(offset?: number): number;
    readInt32LE(offset?: number): number;
    readUInt8(offset?: number): number;
    readUInt16BE(offset?: number): number;
    readUInt16LE(offset?: number): number;
    readUInt32BE(offset?: number): number;
    readUInt32LE(offset?: number): number;
    readFloatBE(offset?: number): number;
    readFloatLE(offset?: number): number;
    readDoubleBE(offset?: number): number;
    readDoubleLE(offset?: number): number;
    readBigInt64BE(offset?: number): bigint;
    readBigInt64LE(offset?: number): bigint;
    readBigUInt64BE(offset?: number): bigint;
    readBigUInt64LE(offset?: number): bigint;

    writeInt8(value: number, offset?: number): number;
    writeInt16BE(value: number, offset?: number): number;
    writeInt16LE(value: number, offset?: number): number;
    writeInt32BE(value: number, offset?: number): number;
    writeInt32LE(value: number, offset?: number): number;
    writeUInt8(value: number, offset?: number): number;
    writeUInt16BE(value: number, offset?: number): number;
    writeUInt16LE(value: number, offset?: number): number;
    writeUInt32BE(value: number, offset?: number): number;
    writeUInt32LE(value: number, offset?: number): number;
    writeFloatBE(value: number, offset?: number): number;
    writeFloatLE(value: number, offset?: number): number;
    writeDoubleBE(value: number, offset?: number): number;
    writeDoubleLE(value: number, offset?: number): number;
    writeBigInt64BE(value: bigint, offset?: number): number;
    writeBigInt64LE(value: bigint, offset?: number): number;
    writeBigUInt64BE(value: bigint, offset?: number): number;
    writeBigUInt64LE(value: bigint, offset?: number): number;
  }

  /** Node's StringDecoder (module string_decoder): text of a byte stream, keeping a split character for the next chunk. */
  export class StringDecoder {
    constructor(encoding?: BufferEncoding);
    readonly encoding: string;
    write(buffer: Uint8Array | string): string;
    end(buffer?: Uint8Array | string): string;
  }

  /** Text of base64: each character of the answer is a byte. Throws a DOMException when `data` is not base64. */
  export function atob(data: string): string;
  /** Base64 of a text whose characters are bytes (up to U+00FF). Throws a DOMException for any other: use `Buffer.from(text).toString("base64")`. */
  export function btoa(data: string): string;
  /** Whether the bytes are text in UTF-8. */
  export function isUtf8(input: Exclude<ArrayBufferView, DataView> | ArrayBuffer): boolean;
  /** Whether every byte is under 0x80. */
  export function isAscii(input: Exclude<ArrayBufferView, DataView> | ArrayBuffer): boolean;
  type TranscodeEncoding = Exclude<BufferEncoding, "hex" | "HEX" | "base64" | "BASE64" | "base64url" | "BASE64URL">;
  /** The bytes of a text from one encoding to another. What the target does not have becomes `?`. */
  export function transcode(source: Uint8Array, fromEnc: TranscodeEncoding, toEnc: TranscodeEncoding): Buffer;
  /** The classes of the globals of the same names. */
  export { Blob, File };
}

declare module "native:stream" {
  import { EventEmitter } from "native:events";
  import { Buffer, BufferEncoding } from "native:buffer";

  export type StreamChunk = string | Buffer | Uint8Array;
  export type StreamCallback = (error?: (Error & { code?: string }) | null) => void;

  /**
   * What `pipe` writes into: any stream-like writable (a Writable, an http
   * response, a socket), as Node only calls these members on it.
   */
  export interface PipeDestination {
    write(chunk: never, ...rest: never[]): boolean;
    end(...args: never[]): unknown;
    on(event: string, listener: (...args: never[]) => void): unknown;
    once(event: string, listener: (...args: never[]) => void): unknown;
    emit(event: string, ...args: never[]): boolean;
    removeListener(event: string, listener: (...args: never[]) => void): unknown;
  }
  export type TransformCallback = (error?: Error | null, data?: unknown) => void;

  export interface StreamOptions {
    autoDestroy?: boolean;
    emitClose?: boolean;
    highWaterMark?: number;
    objectMode?: boolean;
    /** Destroys the stream with an AbortError when it aborts (KNOWN_ISSUES §201). */
    signal?: AbortSignal;
  }

  export interface ReadableOptions extends StreamOptions {
    encoding?: BufferEncoding;
    read?(this: Readable, size: number): void;
    destroy?(this: Readable, error: Error | null, callback: StreamCallback): void;
  }

  export interface WritableOptions extends StreamOptions {
    decodeStrings?: boolean;
    defaultEncoding?: BufferEncoding;
    write?(this: Writable, chunk: unknown, encoding: BufferEncoding, callback: StreamCallback): void;
    writev?(this: Writable, chunks: { chunk: unknown; encoding: BufferEncoding }[], callback: StreamCallback): void;
    final?(this: Writable, callback: StreamCallback): void;
    destroy?(this: Writable, error: Error | null, callback: StreamCallback): void;
  }

  export interface DuplexOptions extends StreamOptions {
    allowHalfOpen?: boolean;
    readable?: boolean;
    writable?: boolean;
    readableObjectMode?: boolean;
    writableObjectMode?: boolean;
    readableHighWaterMark?: number;
    writableHighWaterMark?: number;
    encoding?: BufferEncoding;
    decodeStrings?: boolean;
    defaultEncoding?: BufferEncoding;
    read?(this: Duplex, size: number): void;
    write?(this: Duplex, chunk: unknown, encoding: BufferEncoding, callback: StreamCallback): void;
    writev?(this: Duplex, chunks: { chunk: unknown; encoding: BufferEncoding }[], callback: StreamCallback): void;
    final?(this: Duplex, callback: StreamCallback): void;
    destroy?(this: Duplex, error: Error | null, callback: StreamCallback): void;
  }

  export interface TransformOptions extends DuplexOptions {
    transform?(this: Transform, chunk: unknown, encoding: BufferEncoding, callback: TransformCallback): void;
    flush?(this: Transform, callback: TransformCallback): void;
  }

  export interface FinishedOptions {
    error?: boolean;
    readable?: boolean;
    writable?: boolean;
  }

  /** The legacy stream: `pipe` over 'data'/'end' events. */
  export class Stream extends EventEmitter {
    constructor(options?: StreamOptions);
    pipe<T extends PipeDestination>(destination: T, options?: { end?: boolean }): T;
  }

  /** Node's internal readable state (the fields tests read). */
  export interface ReadableState {
    highWaterMark: number;
    length: number;
    flowing: boolean | null;
    ended: boolean;
    endEmitted: boolean;
    reading: boolean;
    objectMode: boolean;
    resumeScheduled: boolean;
  }

  /** Node's internal writable state (the fields tests read). */
  export interface WritableState {
    highWaterMark: number;
    length: number;
    ending: boolean;
    ended: boolean;
    finished: boolean;
    objectMode: boolean;
    needDrain: boolean;
  }

  export class Readable extends Stream {
    readonly _readableState: ReadableState;
    constructor(options?: ReadableOptions);
    destroyed: boolean;
    get readable(): boolean;
    get readableAborted(): boolean;
    get readableDidRead(): boolean;
    get readableEncoding(): string | null;
    get readableEnded(): boolean;
    get readableFlowing(): boolean | null;
    set readableFlowing(value: boolean | null);
    get readableHighWaterMark(): number;
    get readableLength(): number;
    get readableObjectMode(): boolean;
    get closed(): boolean;
    get errored(): unknown;
    _read(size: number): void;
    _destroy(error: Error | null, callback: StreamCallback): void;
    read(size?: number): unknown;
    setEncoding(encoding: BufferEncoding): this;
    pause(): this;
    resume(): this;
    isPaused(): boolean;
    pipe<T extends PipeDestination>(destination: T, options?: { end?: boolean }): T;
    unpipe(destination?: PipeDestination): this;
    unshift(chunk: unknown, encoding?: BufferEncoding): void;
    push(chunk: unknown, encoding?: BufferEncoding): boolean;
    destroy(error?: Error | null, callback?: StreamCallback): this;
    on(eventName: "close" | "end" | "pause" | "readable" | "resume", listener: () => void): this;
    on(eventName: "data", listener: (chunk: Buffer) => void): this;
    on(eventName: "error", listener: (error: Error) => void): this;
    on(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
  }

  export class Writable extends Stream {
    readonly _writableState: WritableState;
    constructor(options?: WritableOptions);
    destroyed: boolean;
    get writable(): boolean;
    get writableCorked(): number;
    get writableEnded(): boolean;
    get writableFinished(): boolean;
    get writableHighWaterMark(): number;
    get writableLength(): number;
    get writableNeedDrain(): boolean;
    get writableObjectMode(): boolean;
    get closed(): boolean;
    get errored(): unknown;
    _write(chunk: unknown, encoding: BufferEncoding, callback: StreamCallback): void;
    /** Absent unless a subclass or the `writev` option defines it (Node: `Writable.prototype._writev = null`). */
    _writev?(chunks: { chunk: unknown; encoding: BufferEncoding }[], callback: StreamCallback): void;
    /** Absent unless a subclass or the `final` option defines it. */
    _final?(callback: StreamCallback): void;
    _destroy(error: Error | null, callback: StreamCallback): void;
    write(chunk: unknown, callback?: StreamCallback): boolean;
    write(chunk: unknown, encoding?: BufferEncoding, callback?: StreamCallback): boolean;
    end(callback?: StreamCallback): this;
    end(chunk: unknown, callback?: StreamCallback): this;
    end(chunk: unknown, encoding?: BufferEncoding, callback?: StreamCallback): this;
    cork(): void;
    uncork(): void;
    setDefaultEncoding(encoding: BufferEncoding): this;
    destroy(error?: Error | null, callback?: StreamCallback): this;
    on(eventName: "close" | "drain" | "finish" | "prefinish", listener: () => void): this;
    on(eventName: "pipe" | "unpipe", listener: (source: Readable) => void): this;
    on(eventName: "error", listener: (error: Error) => void): this;
    on(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
  }

  export class Duplex extends Readable {
    constructor(options?: DuplexOptions);
    /** The writable side's state (Node keeps both on a Duplex). */
    readonly _writableState: WritableState;
    allowHalfOpen: boolean;
    get writable(): boolean;
    get writableCorked(): number;
    get writableEnded(): boolean;
    get writableFinished(): boolean;
    get writableHighWaterMark(): number;
    get writableLength(): number;
    get writableNeedDrain(): boolean;
    get writableObjectMode(): boolean;
    _write(chunk: unknown, encoding: BufferEncoding, callback: StreamCallback): void;
    /** Absent unless a subclass or the `writev` option defines it (Node: `Writable.prototype._writev = null`). */
    _writev?(chunks: { chunk: unknown; encoding: BufferEncoding }[], callback: StreamCallback): void;
    /** Absent unless a subclass or the `final` option defines it. */
    _final?(callback: StreamCallback): void;
    write(chunk: unknown, callback?: StreamCallback): boolean;
    write(chunk: unknown, encoding?: BufferEncoding, callback?: StreamCallback): boolean;
    end(callback?: StreamCallback): this;
    end(chunk: unknown, callback?: StreamCallback): this;
    end(chunk: unknown, encoding?: BufferEncoding, callback?: StreamCallback): this;
    cork(): void;
    uncork(): void;
    setDefaultEncoding(encoding: BufferEncoding): this;
  }

  export class Transform extends Duplex {
    constructor(options?: TransformOptions);
    _transform(chunk: unknown, encoding: BufferEncoding, callback: TransformCallback): void;
    _flush(callback: TransformCallback): void;
  }

  export class PassThrough extends Transform {
    constructor(options?: TransformOptions);
  }

  /** Any stream, an http message included (Node's eos takes legacy streams). */
  export function finished(stream: Readable | Writable | Stream, callback: StreamCallback): () => void;
  export function finished(stream: Readable | Writable | Stream, options: FinishedOptions, callback: StreamCallback): () => void;
  export function pipeline<T extends Readable | Writable>(...streams: [Readable, ...(Readable | Writable)[], T]): T;
  export function pipeline(...items: (Readable | Writable | StreamCallback)[]): Readable | Writable;
  /** Two Duplex streams wired to each other: what one writes, the other reads. */
  export function duplexPair(options?: DuplexOptions): [Duplex, Duplex];
  /** The default highWaterMark (Node 22: 65536 bytes, 16 objects). */
  export function getDefaultHighWaterMark(objectMode?: boolean): number;
  export function setDefaultHighWaterMark(objectMode: boolean, value: number): void;

  const stream: {
    Stream: typeof Stream;
    Readable: typeof Readable;
    Writable: typeof Writable;
    Duplex: typeof Duplex;
    Transform: typeof Transform;
    PassThrough: typeof PassThrough;
    finished: typeof finished;
    pipeline: typeof pipeline;
    duplexPair: typeof duplexPair;
    getDefaultHighWaterMark: typeof getDefaultHighWaterMark;
    setDefaultHighWaterMark: typeof setDefaultHighWaterMark;
  };
  /** The types of the module through the default import (`stream.Readable`), as in Node. */
  namespace stream {
    type Stream = import("native:stream").Stream;
    type Readable = import("native:stream").Readable;
    type Writable = import("native:stream").Writable;
    type Duplex = import("native:stream").Duplex;
    type Transform = import("native:stream").Transform;
    type PassThrough = import("native:stream").PassThrough;
  }
  export default stream;
}

declare module "native:dgram" {
  import { EventEmitter } from "native:events";
  import { Buffer } from "native:buffer";
  import type { ErrnoException } from "native:net";

  export type SocketType = "udp4" | "udp6";

  /** Options of createSocket. Not here (a compile error, never accepted and ignored): lookup, ipv6Only, reusePort, signal, the block lists. */
  export interface SocketOptions {
    type: SocketType;
    /** SO_REUSEADDR on bind: without it a second bind of the same port fails with EADDRINUSE. */
    reuseAddr?: boolean;
    /** SO_RCVBUF requested once the socket is bound (the kernel may round it). */
    recvBufferSize?: number;
    /** SO_SNDBUF requested once the socket is bound (the kernel may round it). */
    sendBufferSize?: number;
  }

  /** The sender of a datagram, as 'message' reports it. */
  export interface RemoteInfo {
    address: string;
    family: "IPv4" | "IPv6";
    port: number;
    size: number;
  }

  /** The local or connected end of a socket. */
  export interface AddressInfo {
    address: string;
    family: "IPv4" | "IPv6";
    port: number;
  }

  export interface BindOptions {
    port?: number;
    address?: string;
  }

  /** A send callback: the error, or null and the bytes sent. */
  export type SendCallback = (error: ErrnoException | null, bytes: number) => void;

  export class Socket extends EventEmitter {
    constructor(type: SocketType | SocketOptions, callback?: (msg: Buffer, rinfo: RemoteInfo) => void);
    readonly type: SocketType;

    /** Binds to `port` (0: any) on `address` (default: every interface); 'listening' follows on a later turn. */
    bind(port?: number, address?: string, callback?: () => void): this;
    bind(port: number, callback: () => void): this;
    bind(callback: () => void): this;
    bind(options: BindOptions, callback?: () => void): this;

    /** Sends one datagram; binds to a random port first when the socket is not bound. */
    send(msg: string | Uint8Array, port: number, address?: string, callback?: SendCallback): void;
    send(msg: string | Uint8Array, port: number, callback: SendCallback): void;
    send(msg: Uint8Array, offset: number, length: number, port: number, address?: string, callback?: SendCallback): void;
    send(msg: string | Uint8Array, offset: number, length: number, port: number, callback: SendCallback): void;
    /** On a connected socket the destination is the connected one. */
    send(msg: string | Uint8Array, callback?: SendCallback): void;
    send(msg: string | Uint8Array, offset: number, length: number, callback?: SendCallback): void;

    /** Sets the default destination of send; 'connect' follows. */
    connect(port: number, address?: string, callback?: () => void): void;
    connect(port: number, callback: () => void): void;
    disconnect(): void;
    /** The local end: throws before the bind and after close. */
    address(): AddressInfo;
    /** The connected end: throws on a socket that is not connected. */
    remoteAddress(): AddressInfo;

    close(callback?: () => void): this;
    ref(): this;
    unref(): this;

    setRecvBufferSize(size: number): void;
    setSendBufferSize(size: number): void;
    getRecvBufferSize(): number;
    getSendBufferSize(): number;

    addListener(eventName: "message", listener: (this: Socket, msg: Buffer, rinfo: RemoteInfo) => void): this;
    addListener(eventName: "listening" | "close" | "connect", listener: (this: Socket) => void): this;
    addListener(eventName: "error", listener: (this: Socket, error: ErrnoException) => void): this;
    addListener(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    on(eventName: "message", listener: (this: Socket, msg: Buffer, rinfo: RemoteInfo) => void): this;
    on(eventName: "listening" | "close" | "connect", listener: (this: Socket) => void): this;
    on(eventName: "error", listener: (this: Socket, error: ErrnoException) => void): this;
    on(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    once(eventName: "message", listener: (this: Socket, msg: Buffer, rinfo: RemoteInfo) => void): this;
    once(eventName: "listening" | "close" | "connect", listener: (this: Socket) => void): this;
    once(eventName: "error", listener: (this: Socket, error: ErrnoException) => void): this;
    once(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
  }

  export function createSocket(type: SocketType | SocketOptions, callback?: (msg: Buffer, rinfo: RemoteInfo) => void): Socket;

  export const dgram: {
    Socket: typeof Socket;
    createSocket: typeof createSocket;
  };

  export default dgram;
}

declare module "native:net" {
  import { EventEmitter } from "native:events";
  import { Buffer, BufferEncoding } from "native:buffer";
  import { Duplex, DuplexOptions, StreamCallback, StreamChunk } from "native:stream";

  export type IPVersion = 4 | 6;
  export type AddressFamily = "IPv4" | "IPv6";
  export type SocketAddressFamily = "ipv4" | "ipv6";
  export type BlockListAddressFamily = SocketAddressFamily | AddressFamily;
  export type SocketReadyState = "opening" | "open" | "readOnly" | "writeOnly" | "closed";
  export interface LookupAddress {
    address: string;
    family: number;
  }
  /** Node's lookup: one address, or every one with `options.all` (autoSelectFamily). */
  export type LookupFunction = (
    hostname: string,
    options: { family?: number; hints?: number; all?: boolean },
    callback: (error: Error | null, address?: string | LookupAddress[], family?: number) => void,
  ) => void;

  export interface AddressInfo {
    address: string;
    family: AddressFamily;
    port: number;
  }

  /** A system error of a socket: Error with Node's errno fields. */
  export interface ErrnoException extends Error {
    errno?: number;
    code?: string;
    syscall?: string;
    address?: string;
    port?: number;
    /** Where a tls.connect was connecting when TCP ended before the handshake (Node's onConnectEnd). */
    host?: string;
    path?: string;
    localAddress?: string;
    /** The OpenSSL error of a TLS failure: its library ('SSL routines'), as Node's err.library. */
    library?: string;
    /** autoSelectFamily with every address failed: an AggregateError, one error per attempt. */
    errors?: ErrnoException[];
    /** HTTP parse errors (HPE_*): llhttp's reason, the bytes consumed and the packet. */
    reason?: string;
    bytesParsed?: number;
    rawPacket?: Uint8Array;
  }

  export interface DropArgument {
    localAddress?: string;
    localPort?: number;
    localFamily?: AddressFamily;
    remoteAddress?: string;
    remotePort?: number;
    remoteFamily?: AddressFamily;
  }

  export interface ListenOptions {
    host?: string;
    port?: number;
    path?: string;
    backlog?: number;
    exclusive?: boolean;
    readableAll?: boolean;
    writableAll?: boolean;
    ipv6Only?: boolean;
    /** SO_REUSEPORT on the listening socket (features/net/runtime/index.ts listen, process/runtime/tcp.ts:349). */
    reusePort?: boolean;
    /** Listens on this descriptor, ahead of port/path; one that is not a socket fails in 'error' (EINVAL, ENOTSOCK) as in Node (tcp.ts __ntsc_tcp_listen_fd). */
    fd?: number;
    signal?: unknown;
  }

  export interface ServerOptions {
    allowHalfOpen?: boolean;
    pauseOnConnect?: boolean;
    noDelay?: boolean;
    keepAlive?: boolean;
    keepAliveInitialDelay?: number;
    highWaterMark?: number;
    /** Connections from an address it matches are closed at once, without 'connection' or 'drop' (Node). */
    blockList?: BlockList;
  }

  /** Node's onread: reads go into `buffer` (or the generator's next one) and to `callback`; false pauses. */
  export interface OnReadOpts {
    buffer: Uint8Array | (() => Uint8Array);
    callback(bytesWritten: number, buffer: Uint8Array): boolean | void;
  }

  export interface TcpSocketConnectOpts {
    onread?: OnReadOpts;
    /** null or undefined is localhost, as in Node. */
    host?: string | null;
    /** A number, or a string of digits as Node's validatePort accepts. */
    port: number | string;
    localAddress?: string;
    localPort?: number;
    /** 4, 6 or 0; 'IPv4' and 'IPv6' too, as Node's socketToDnsFamily accepts (an AddressInfo's family). */
    family?: number | "IPv4" | "IPv6";
    hints?: number;
    lookup?: LookupFunction;
    noDelay?: boolean;
    keepAlive?: boolean;
    keepAliveInitialDelay?: number;
    /** A resolved address it matches fails the connect with ERR_IP_BLOCKED. */
    blockList?: BlockList;
    autoSelectFamily?: boolean;
    autoSelectFamilyAttemptTimeout?: number;
  }

  export interface IpcSocketConnectOpts {
    path: string;
    onread?: OnReadOpts;
  }

  export type SocketConnectOpts = TcpSocketConnectOpts | IpcSocketConnectOpts;
  /** What net.connect takes: where to connect and the socket's own options (stream sizes...), as Node's NetConnectOpts. */
  export type NetConnectOpts = SocketConnectOpts & SocketConstructorOpts;

  export interface SocketConstructorOpts extends DuplexOptions {
    fd?: number;
    readable?: boolean;
    writable?: boolean;
    noDelay?: boolean;
    keepAlive?: boolean;
    keepAliveInitialDelay?: number;
  }

  export interface SocketAddressInitOptions {
    address: string;
    family?: SocketAddressFamily | AddressFamily;
    port: number;
    flowlabel?: number;
  }

  export class SocketAddress {
    constructor(options: SocketAddressInitOptions);
    readonly address: string;
    readonly family: SocketAddressFamily;
    readonly flowlabel: number;
    readonly port: number;
    static parse(input: string): SocketAddress | undefined;
  }

  export class BlockList {
    readonly rules: string[];
    addAddress(address: string, type?: BlockListAddressFamily): void;
    addRange(start: string, end: string, type?: BlockListAddressFamily): void;
    addSubnet(net: string, prefix: number, type?: BlockListAddressFamily): void;
    check(address: string, type?: BlockListAddressFamily): boolean;
  }

  export class Socket extends Duplex {
    /**
     * The HTTP parser of a connection http drives (Node's socket.parser), null
     * when freed. Optional: http sets it, and a test may `delete` it.
     */
    parser?: unknown;
    /** The http message (request or response) using the socket, null when none. */
    _httpMessage: unknown;
    /** http paused reading the socket (backpressure of a request body). */
    _paused: boolean;
    constructor(options?: SocketConstructorOpts);
    get bufferSize(): number;
    readonly bytesRead: number;
    get bytesWritten(): number;
    readonly connecting: boolean;
    readonly localAddress?: string;
    readonly localFamily?: AddressFamily;
    readonly localPort?: number;
    get pending(): boolean;
    get readyState(): SocketReadyState;
    readonly remoteAddress?: string;
    readonly remoteFamily?: AddressFamily;
    readonly remotePort?: number;
    /** The `address:port` tried by autoSelectFamily, in order (set once a lookup gives more than one address). */
    readonly autoSelectFamilyAttemptedAddresses: string[];
    /** The server that accepted the socket, null for a client socket. */
    server: Server | null;
    timeout: number;

    address(): AddressInfo | {};
    connect(options: SocketConnectOpts, connectionListener?: (this: Socket) => void): this;
    connect(port: number, host?: string, connectionListener?: (this: Socket) => void): this;
    connect(port: number, connectionListener?: (this: Socket) => void): this;
    connect(path: string, connectionListener?: (this: Socket) => void): this;
    destroy(error?: Error): this;
    destroySoon(): void;
    end(callback?: StreamCallback): this;
    end(chunk: StreamChunk, callback?: StreamCallback): this;
    end(chunk: StreamChunk, encoding?: BufferEncoding, callback?: StreamCallback): this;
    pause(): this;
    ref(): this;
    resetAndDestroy(): this;
    resume(): this;
    setEncoding(encoding?: BufferEncoding): this;
    setKeepAlive(enable?: boolean, initialDelay?: number): this;
    setNoDelay(noDelay?: boolean): this;
    setTimeout(timeout: number, callback?: () => void): this;
    unref(): this;
    write(buffer: Uint8Array | string, callback?: StreamCallback): boolean;
    write(buffer: Uint8Array | string, encoding?: BufferEncoding, callback?: StreamCallback): boolean;

    addListener(eventName: "close", listener: (this: Socket, hadError: boolean) => void): this;
    addListener(eventName: "connect" | "drain" | "end" | "ready" | "timeout", listener: (this: Socket) => void): this;
    addListener(eventName: "data", listener: (this: Socket, data: Buffer) => void): this;
    addListener(eventName: "error", listener: (this: Socket, error: ErrnoException) => void): this;
    addListener(
      eventName: "lookup",
      listener: (error: Error | null, address: string, family: string | number, host: string) => void,
    ): this;
    addListener(eventName: "connectionAttempt" | "connectionAttemptTimeout", listener: (ip: string, port: number, family: number) => void): this;
    addListener(eventName: "connectionAttemptFailed", listener: (ip: string, port: number, family: number, error: Error) => void): this;
    addListener(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    on(eventName: "close", listener: (this: Socket, hadError: boolean) => void): this;
    on(eventName: "connect" | "drain" | "end" | "ready" | "timeout", listener: (this: Socket) => void): this;
    on(eventName: "data", listener: (this: Socket, data: Buffer) => void): this;
    on(eventName: "error", listener: (this: Socket, error: ErrnoException) => void): this;
    on(
      eventName: "lookup",
      listener: (error: Error | null, address: string, family: string | number, host: string) => void,
    ): this;
    on(eventName: "connectionAttempt" | "connectionAttemptTimeout", listener: (ip: string, port: number, family: number) => void): this;
    on(eventName: "connectionAttemptFailed", listener: (ip: string, port: number, family: number, error: Error) => void): this;
    on(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    once(eventName: "close", listener: (this: Socket, hadError: boolean) => void): this;
    once(eventName: "connect" | "drain" | "end" | "ready" | "timeout", listener: (this: Socket) => void): this;
    once(eventName: "data", listener: (this: Socket, data: Buffer) => void): this;
    once(eventName: "error", listener: (this: Socket, error: ErrnoException) => void): this;
    once(
      eventName: "lookup",
      listener: (error: Error | null, address: string, family: string | number, host: string) => void,
    ): this;
    once(eventName: "connectionAttempt" | "connectionAttemptTimeout", listener: (ip: string, port: number, family: number) => void): this;
    once(eventName: "connectionAttemptFailed", listener: (ip: string, port: number, family: number, error: Error) => void): this;
    once(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
  }

  export class Server extends EventEmitter {
    // Listener first, like http.Server: a callback tried against ServerOptions first would fix its parameter as unknown.
    constructor(connectionListener?: (socket: Socket) => void);
    constructor(options?: ServerOptions, connectionListener?: (socket: Socket) => void);
    connections: number;
    listening: boolean;
    /** The accepted sockets keep their writable side after 'end' (options.allowHalfOpen). */
    allowHalfOpen: boolean;
    /** The accepted sockets start paused (options.pauseOnConnect). */
    pauseOnConnect: boolean;
    /** undefined (no limit) until set; 0 drops every connection. */
    maxConnections: number | undefined;

    address(): AddressInfo | string | null;
    close(callback?: (error?: Error) => void): this;
    closeAllConnections(): void;
    closeIdleConnections(): void;
    getConnections(callback: (error: Error | null, count: number) => void): void;
    listen(port?: number, hostname?: string, backlog?: number, listeningListener?: (this: Server) => void): this;
    /** A port as text: Node takes a numeric string as the port and any other string as a pipe path. */
    listen(port?: number | string, hostname?: string, listeningListener?: (this: Server) => void): this;
    listen(port?: number, listeningListener?: (this: Server) => void): this;
    listen(listeningListener?: (this: Server) => void): this;
    listen(options: ListenOptions, listeningListener?: (this: Server) => void): this;
    listen(path: string, backlog?: number, listeningListener?: (this: Server) => void): this;
    listen(path: string, listeningListener?: (this: Server) => void): this;
    ref(): this;
    unref(): this;

    addListener(eventName: "close" | "listening", listener: (this: Server) => void): this;
    addListener(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    addListener(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    addListener(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    addListener(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    on(eventName: "close" | "listening", listener: (this: Server) => void): this;
    on(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    on(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    on(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    on(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    once(eventName: "close" | "listening", listener: (this: Server) => void): this;
    once(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    once(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    once(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    once(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
  }

  export function createServer(connectionListener?: (socket: Socket) => void): Server;
  export function createServer(options?: ServerOptions, connectionListener?: (socket: Socket) => void): Server;
  /** Happy-eyeballs defaults (stored and validated as in Node). */
  export function getDefaultAutoSelectFamily(): boolean;
  export function setDefaultAutoSelectFamily(value: boolean): void;
  export function getDefaultAutoSelectFamilyAttemptTimeout(): number;
  export function setDefaultAutoSelectFamilyAttemptTimeout(value: number): void;
  export function createConnection(options: NetConnectOpts, connectionListener?: (this: Socket) => void): Socket;
  /** A port may be a numeric string (a URL's port), as Node's normalizeArgs takes it. */
  export function createConnection(port: number | string, host?: string, connectionListener?: (this: Socket) => void): Socket;
  export function createConnection(port: number, connectionListener?: (this: Socket) => void): Socket;
  export function createConnection(path: string, connectionListener?: (this: Socket) => void): Socket;
  export function connect(options: NetConnectOpts, connectionListener?: (this: Socket) => void): Socket;
  export function connect(port: number | string, host?: string, connectionListener?: (this: Socket) => void): Socket;
  export function connect(port: number, connectionListener?: (this: Socket) => void): Socket;
  export function connect(path: string, connectionListener?: (this: Socket) => void): Socket;
  /** Deprecated (DEP0121): warns once and does nothing outside Windows, as in Node. */
  export function _setSimultaneousAccepts(handle?: unknown): void;
  export function isIP(input: string): 0 | IPVersion;
  export function isIPv4(input: string): boolean;
  export function isIPv6(input: string): boolean;

  export const net: {
    BlockList: typeof BlockList;
    Server: typeof Server;
    Socket: typeof Socket;
    SocketAddress: typeof SocketAddress;
    /** Node's legacy alias of Socket. */
    Stream: typeof Socket;
    connect: typeof connect;
    createConnection: typeof createConnection;
    createServer: typeof createServer;
    isIP: typeof isIP;
    isIPv4: typeof isIPv4;
    isIPv6: typeof isIPv6;
    getDefaultAutoSelectFamily: typeof getDefaultAutoSelectFamily;
    setDefaultAutoSelectFamily: typeof setDefaultAutoSelectFamily;
    getDefaultAutoSelectFamilyAttemptTimeout: typeof getDefaultAutoSelectFamilyAttemptTimeout;
    setDefaultAutoSelectFamilyAttemptTimeout: typeof setDefaultAutoSelectFamilyAttemptTimeout;
  };

  export default net;
}

declare module "native:tls" {
  import { Buffer } from "native:buffer";
  import { EventEmitter } from "native:events";
  import { Socket, Server as NetServer, ServerOptions as NetServerOptions, LookupFunction, DropArgument, ErrnoException } from "native:net";
  import type { Duplex } from "native:stream";

  /** Subject or issuer of a certificate, as Node shows it. */
  export interface Certificate {
    C?: string;
    ST?: string;
    L?: string;
    O?: string;
    OU?: string;
    CN?: string;
    emailAddress?: string;
  }
  export interface PeerCertificate {
    subject: Certificate;
    issuer: Certificate;
    subjectaltname?: string;
    /** The Authority Information Access methods Node names (others by their dotted OID). */
    infoAccess?: { "OCSP - URI"?: string[]; "CA Issuers - URI"?: string[]; [method: string]: string[] | undefined };
    ca: boolean;
    /** RSA keys. */
    modulus?: string;
    exponent?: string;
    bits?: number;
    pubkey?: Buffer;
    /** EC keys. */
    asn1Curve?: string;
    nistCurve?: string;
    valid_from: string;
    valid_to: string;
    fingerprint: string;
    fingerprint256: string;
    fingerprint512: string;
    ext_key_usage?: string[];
    serialNumber: string;
    raw: Buffer;
  }
  /** getPeerCertificate(true): the chain through issuerCertificate (a root points at itself). */
  export interface DetailedPeerCertificate extends PeerCertificate {
    issuerCertificate: DetailedPeerCertificate;
  }
  export interface CipherNameAndProtocol {
    name: string;
    standardName: string;
    version: string;
  }
  export type PemInput = string | Buffer | Array<string | Buffer>;
  export type SecureVersion = "TLSv1.3" | "TLSv1.2" | "TLSv1.1" | "TLSv1";
  /** A private key with its own passphrase, in a `key` list. */
  export interface KeyObject {
    pem: string | Buffer;
    passphrase?: string;
  }
  /** A PFX (PKCS#12) with its own passphrase, in a `pfx` list. */
  export interface PxfObject {
    buf: string | Buffer;
    passphrase?: string;
  }
  /**
   * Node's secure-context options, checked as Node checks them (KNOWN_ISSUES
   * §192). Only TLS 1.3 with an RSA server key is negotiated here (§158):
   * ca/cert/key are used, the other settings are checked and have no effect yet.
   */
  export interface SecureContextOptions {
    ca?: PemInput;
    cert?: PemInput;
    key?: string | Buffer | Array<string | Buffer | KeyObject>;
    pfx?: string | Buffer | Array<string | Buffer | PxfObject> | null;
    passphrase?: string | null;
    ciphers?: string;
    sigalgs?: string | null;
    ecdhCurve?: string;
    dhparam?: string | Buffer | null;
    honorCipherOrder?: boolean;
    minVersion?: SecureVersion;
    maxVersion?: SecureVersion;
    secureProtocol?: string;
    secureOptions?: number;
    sessionIdContext?: string | null;
    sessionTimeout?: number | null;
    ticketKeys?: Uint8Array | DataView | null;
    crl?: PemInput | null;
    clientCertEngine?: string | null;
    privateKeyEngine?: string | null;
    privateKeyIdentifier?: string | null;
    allowPartialTrustChain?: boolean;
  }
  /**
   * What `createSecureContext` accepts for `ciphers`: `null` means "the default list", like `undefined`
   * (the runtime treats both the same). It is an INPUT type only: `SecureContextOptions.ciphers` is what
   * a reader (a replaced `createSecureContext`, a connect option) sees and never holds `null`.
   */
  export interface SecureContextInputOptions extends Omit<SecureContextOptions, "ciphers"> {
    ciphers?: string | null;
  }
  export interface SecureContext {
    context: unknown;
  }
  export interface CommonConnectionOptions {
    ALPNProtocols?: string[] | Uint8Array;
    rejectUnauthorized?: boolean;
    secureContext?: SecureContext;
    enableTrace?: boolean;
    requestCert?: boolean;
    /** The answer is a SecureContext, the options of one (`context.context || context`), or none (null, undefined) for the default certificate. */
    SNICallback?: (servername: string, callback: (error: Error | null, context?: SecureContext | SecureContextOptions | null) => void) => void;
  }
  export interface ConnectionOptions extends SecureContextOptions, CommonConnectionOptions {
    /** Destroys the socket with an AbortError when it aborts (KNOWN_ISSUES §201). */
    signal?: AbortSignal;
    host?: string;
    port?: number;
    path?: string;
    socket?: Socket | Duplex;
    servername?: string;
    localAddress?: string;
    family?: number;
    /** dns.lookup hints; tls.connect hands its options to net's connect. */
    hints?: number;
    lookup?: LookupFunction;
    timeout?: number;
    allowHalfOpen?: boolean;
    highWaterMark?: number;
    keepAlive?: boolean;
    session?: Buffer;
    minDHSize?: number;
    requestOCSP?: boolean;
    checkServerIdentity?: (hostname: string, cert: PeerCertificate) => Error | undefined | void;
  }
  export interface TlsOptions extends SecureContextOptions, CommonConnectionOptions, NetServerOptions {
    handshakeTimeout?: number;
    ALPNCallback?: (arg: { servername: string; protocols: string[] }) => string | undefined;
    /**
     * PSK server: the key for the client's identity (or `{ psk }`); null or undefined refuses it, as in Node.
     * ATENCAO: o runtime so VALIDA o tipo da opcao (tls/runtime/index.ts); nao negocia PSK (nao e chamada).
     */
    pskCallback?: (socket: TLSSocket, identity: string) => DataView | Uint8Array | { psk: DataView | Uint8Array } | null | undefined;
    /** The hint a PSK server sends the client with the handshake (so validada, nao enviada: ver pskCallback). */
    pskIdentityHint?: string;
  }
  /** `new tls.TLSSocket(socket, options)`: Node's TLSSocket options. */
  export interface TLSSocketOptions extends SecureContextOptions, CommonConnectionOptions {
    isServer?: boolean;
    server?: NetServer;
    session?: Buffer;
    requestOCSP?: boolean;
    allowHalfOpen?: boolean;
  }
  /** Node's getEphemeralKeyInfo() result. */
  export interface EphemeralKeyInfo {
    type?: string;
    name?: string;
    size?: number;
  }

  /** TLS 1.3 over a net.Socket transport (TLS_AES_128_GCM_SHA256, X25519). */
  export class TLSSocket extends Socket {
    constructor(socket?: Socket | Duplex | null, options?: TLSSocketOptions);
    encrypted: true;
    authorized: boolean;
    authorizationError: string | null;
    alpnProtocol: string | false | null;
    servername: string | false | null;
    /** Node's internals the tests read: the handshake is done / still running. */
    _secureEstablished: boolean;
    secureConnecting: boolean;
    setServername(name: string): void;
    getSession(): Buffer | undefined;
    getTLSTicket(): Buffer | undefined;
    getEphemeralKeyInfo(): EphemeralKeyInfo | Record<string, never> | null;
    disableRenegotiation(): void;
    getPeerCertificate(detailed: true): DetailedPeerCertificate | Record<string, never>;
    getPeerCertificate(detailed?: false): PeerCertificate | Record<string, never>;
    getPeerCertificate(detailed?: boolean): PeerCertificate | DetailedPeerCertificate | Record<string, never>;
    /** This end's certificate ({} without one), null before there is a handle. */
    getCertificate(): PeerCertificate | Record<string, never> | null;
    getX509Certificate(): import("native:crypto").X509Certificate | undefined;
    getPeerX509Certificate(): import("native:crypto").X509Certificate | undefined;
    getProtocol(): string | null;
    getCipher(): CipherNameAndProtocol;
    isSessionReused(): boolean;
    /** TLS 1.3 has no renegotiation: false, and OpenSSL's 'wrong ssl version' error to the callback. */
    renegotiate(options: { rejectUnauthorized?: boolean; requestCert?: boolean }, callback: (err: Error | null) => void): undefined | boolean;
    /** RFC 8446's TLS-Exporter: `length` bytes for `label` (and `context`). */
    exportKeyingMaterial(length: number, label: string, context?: Buffer): Buffer;
  }
  export class Server extends NetServer {
    constructor(options?: TlsOptions, secureConnectionListener?: (socket: TLSSocket) => void);
    /** A context for the clients whose SNI matches `hostname` (`*` is one label); the last added match wins. */
    addContext(hostname: string, context: SecureContextOptions | SecureContext): void;
    /** The 48-byte session ticket keys. */
    getTicketKeys(): Buffer;
    setTicketKeys(keys: Uint8Array | DataView): void;
    /** The events of a tls.Server (net.Server's repeated: declaring `on` here hides the base overloads). */
    addListener(eventName: "close" | "listening", listener: (this: Server) => void): this;
    addListener(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    addListener(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    addListener(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    addListener(eventName: "keylog", listener: (line: Buffer, tlsSocket: TLSSocket) => void): this;
    addListener(eventName: "newSession", listener: (sessionId: Buffer, sessionData: Buffer, callback: () => void) => void): this;
    addListener(eventName: "resumeSession", listener: (sessionId: Buffer, callback: (err: Error | null, sessionData?: Buffer | null) => void) => void): this;
    addListener(eventName: "secureConnection", listener: (tlsSocket: TLSSocket) => void): this;
    addListener(eventName: "tlsClientError", listener: (err: Error, tlsSocket: TLSSocket) => void): this;
    addListener(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    on(eventName: "close" | "listening", listener: (this: Server) => void): this;
    on(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    on(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    on(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    on(eventName: "keylog", listener: (line: Buffer, tlsSocket: TLSSocket) => void): this;
    on(eventName: "newSession", listener: (sessionId: Buffer, sessionData: Buffer, callback: () => void) => void): this;
    on(eventName: "resumeSession", listener: (sessionId: Buffer, callback: (err: Error | null, sessionData?: Buffer | null) => void) => void): this;
    on(eventName: "secureConnection", listener: (tlsSocket: TLSSocket) => void): this;
    on(eventName: "tlsClientError", listener: (err: Error, tlsSocket: TLSSocket) => void): this;
    on(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    once(eventName: "close" | "listening", listener: (this: Server) => void): this;
    once(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    once(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    once(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    once(eventName: "keylog", listener: (line: Buffer, tlsSocket: TLSSocket) => void): this;
    once(eventName: "newSession", listener: (sessionId: Buffer, sessionData: Buffer, callback: () => void) => void): this;
    once(eventName: "resumeSession", listener: (sessionId: Buffer, callback: (err: Error | null, sessionData?: Buffer | null) => void) => void): this;
    once(eventName: "secureConnection", listener: (tlsSocket: TLSSocket) => void): this;
    once(eventName: "tlsClientError", listener: (err: Error, tlsSocket: TLSSocket) => void): this;
    once(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    prependListener(eventName: "close" | "listening", listener: (this: Server) => void): this;
    prependListener(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    prependListener(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    prependListener(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    prependListener(eventName: "keylog", listener: (line: Buffer, tlsSocket: TLSSocket) => void): this;
    prependListener(eventName: "newSession", listener: (sessionId: Buffer, sessionData: Buffer, callback: () => void) => void): this;
    prependListener(eventName: "resumeSession", listener: (sessionId: Buffer, callback: (err: Error | null, sessionData?: Buffer | null) => void) => void): this;
    prependListener(eventName: "secureConnection", listener: (tlsSocket: TLSSocket) => void): this;
    prependListener(eventName: "tlsClientError", listener: (err: Error, tlsSocket: TLSSocket) => void): this;
    prependListener(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
    prependOnceListener(eventName: "close" | "listening", listener: (this: Server) => void): this;
    prependOnceListener(eventName: "connection", listener: (this: Server, socket: Socket) => void): this;
    prependOnceListener(eventName: "drop", listener: (this: Server, data?: DropArgument) => void): this;
    prependOnceListener(eventName: "error", listener: (this: Server, error: ErrnoException) => void): this;
    prependOnceListener(eventName: "keylog", listener: (line: Buffer, tlsSocket: TLSSocket) => void): this;
    prependOnceListener(eventName: "newSession", listener: (sessionId: Buffer, sessionData: Buffer, callback: () => void) => void): this;
    prependOnceListener(eventName: "resumeSession", listener: (sessionId: Buffer, callback: (err: Error | null, sessionData?: Buffer | null) => void) => void): this;
    prependOnceListener(eventName: "secureConnection", listener: (tlsSocket: TLSSocket) => void): this;
    prependOnceListener(eventName: "tlsClientError", listener: (err: Error, tlsSocket: TLSSocket) => void): this;
    prependOnceListener(eventName: import("native:events").EventName, listener: import("native:events").Listener): this;
  }

  export function connect(options: ConnectionOptions, secureConnectListener?: () => void): TLSSocket;
  export function connect(port: number, host?: string, options?: ConnectionOptions, secureConnectListener?: () => void): TLSSocket;
  export function connect(port: number, options?: ConnectionOptions, secureConnectListener?: () => void): TLSSocket;
  export function connect(port: number, secureConnectListener?: () => void): TLSSocket;
  export function connect(path: string, options?: ConnectionOptions, secureConnectListener?: () => void): TLSSocket;
  export function createServer(secureConnectionListener?: (socket: TLSSocket) => void): Server;
  /** `options` may be undefined, as in Node (`options = options || {}`). */
  export function createServer(options: TlsOptions | undefined, secureConnectionListener?: (socket: TLSSocket) => void): Server;
  /** @deprecated (DEP0064) `encrypted` carries the TLS bytes; `cleartext` is a TLSSocket over its other side. */
  export interface SecurePair extends EventEmitter {
    readonly encrypted: Duplex;
    readonly cleartext: TLSSocket;
    readonly credentials: SecureContext;
    readonly server: unknown;
    destroy(): void;
  }
  /** @deprecated (DEP0064): use new TLSSocket. */
  export function createSecurePair(
    context?: SecureContext | null,
    isServer?: boolean,
    requestCert?: boolean,
    rejectUnauthorized?: boolean,
    options?: TLSSocketOptions,
  ): SecurePair;
  /** The error `checkServerIdentity` returns on a mismatch (Node's ERR_TLS_CERT_ALTNAME_INVALID). */
  export interface CertificateAltnameError extends Error {
    code: "ERR_TLS_CERT_ALTNAME_INVALID";
    reason: string;
    host: string;
    cert: PeerCertificate;
  }
  export function checkServerIdentity(hostname: string, cert: PeerCertificate): CertificateAltnameError | undefined;
  export function getCiphers(): string[];
  export function createSecureContext(options?: SecureContextInputOptions): SecureContext;
  export const DEFAULT_MIN_VERSION: string;
  export const DEFAULT_MAX_VERSION: string;
  export const DEFAULT_ECDH_CURVE: string;
  export const DEFAULT_CIPHERS: string;
  export const CLIENT_RENEG_LIMIT: number;
  export const CLIENT_RENEG_WINDOW: number;
  /** The ALPN wire list of `protocols` (names prefixed by their length) in `out.ALPNProtocols`. */
  export function convertALPNProtocols(protocols: string[] | Uint8Array, out: { ALPNProtocols?: Buffer }): void;
  /** The root certificates Node bundles (the Mozilla CA store), PEM. */
  export const rootCertificates: readonly string[];
  /** The CA certificates of a store, PEM: "default" (what connections trust), "bundled", "extra" (NODE_EXTRA_CA_CERTS) or "system". */
  export function getCACertificates(type?: "default" | "bundled" | "system" | "extra"): string[];
  /** Replaces the default store (what connections without `ca` trust). */
  export function setDefaultCACertificates(certs: ReadonlyArray<string | ArrayBufferView>): void;

  export const tls: {
    TLSSocket: typeof TLSSocket;
    Server: typeof Server;
    connect: typeof connect;
    createServer: typeof createServer;
    checkServerIdentity: typeof checkServerIdentity;
    getCiphers: typeof getCiphers;
    // Same INPUT type as the named export. Declared as a method (not a function-typed property) so that a hook
    // written against the READ type (`tls.createSecureContext = function(options?: SecureContextOptions)`, as in
    // Node's tests) stays assignable: method parameters are bivariant.
    createSecureContext(options?: SecureContextInputOptions): SecureContext;
    DEFAULT_MIN_VERSION: string;
    DEFAULT_MAX_VERSION: string;
    DEFAULT_ECDH_CURVE: string;
    DEFAULT_CIPHERS: string;
    CLIENT_RENEG_LIMIT: number;
    CLIENT_RENEG_WINDOW: number;
    convertALPNProtocols: typeof convertALPNProtocols;
    createSecurePair: typeof createSecurePair;
    rootCertificates: readonly string[];
    getCACertificates: typeof getCACertificates;
    setDefaultCACertificates: typeof setDefaultCACertificates;
  };

  export default tls;
}

declare module "native:link" {
  /**
   * Requisito de link declarado ao lado do codigo que o cria. Sem efeito em
   * tempo de execucao: o compilador coleta a declaracao e a devolve para quem
   * linka; a chamada e removida do programa.
   *
   * A selecao por plataforma sai de graca dos platform-files — um
   * `vault.macos.ts` so e compilado em `--platform=darwin`, entao o que ele
   * declara ja e especifico daquele alvo.
   *
   *   import { framework, library, linkFlag } from "native:link";
   *   framework("Security");        // -framework Security   (alvos Apple)
   *   library("objc");              // -lobjc
   *   linkFlag("-Wl,-init,_main");  // repassado literalmente
   *
   * O argumento precisa ser string literal: o requisito e resolvido em tempo de
   * compilacao.
   */
  export function framework(name: string): void;
  export function library(name: string): void;
  export function linkFlag(flag: string): void;

  /** What the app around the program has to say to its system. Everything in it is written out here: it is read when the program is compiled. */
  export interface AppNeeds {
    /** `<uses-permission>` of the manifest of Android. */
    readonly androidPermissions?: readonly string[];
    /** A `<service>` of the manifest of Android, by the name of its class. The same one asked for twice has the values of both, as in `a|b`. */
    readonly androidServices?: Readonly<Record<string, Readonly<Record<string, string>>>>;
    /** Lists of the Info.plist of an app of Apple. `$(PRODUCT_BUNDLE_IDENTIFIER)` is the id of the app. */
    readonly infoPlist?: Readonly<Record<string, readonly string[]>>;
  }
  /**
   * The app needs `needs` if a class of the program extends `base`. With `having`, only if the class has these static values:
   *
   *   whenExtended(Player, { kind: "music" }, { infoPlist: { UIBackgroundModes: ["audio"] } });
   */
  export function whenExtended(base: abstract new (...given: never[]) => object, needs: AppNeeds): void;
  export function whenExtended(base: abstract new (...given: never[]) => object, having: Readonly<Record<string, string>>, needs: AppNeeds): void;
}

declare module "native:react" {
  export type ParameterType = "string" | "double";
  export type ResultType = "boolean" | "string";

  export interface Parameter {
    name: string;
    type: ParameterType;
  }

  export interface Method {
    name: string;
    parameters: Parameter[];
    result: ResultType;
  }

  export interface ModuleDefinition {
    name: string;
    library: string;
    methods: Method[];
  }

  /** Compile-time declaration; the call is removed from the native program. */
  export function module(definition: ModuleDefinition): void;
}

declare module "native:mem" {
  import type { ptr, usize } from "native:ffi";
  /**
   * Raw pointer load/store lane for systems code. Unsafe by contract: no bounds
   * checks. `off` defaults to 0. Integer reads return a JS number that stays
   * allocation-free as a tagged int (61-bit range: pointers, sizes, monotonic-ns
   * timestamps); a `readUsize` above 2^61 is lossy until the raw usize lane lands.
   */
  export const mem: {
    readU8(p: ptr, off?: usize): number;
    readI8(p: ptr, off?: usize): number;
    readU16(p: ptr, off?: usize): number;
    readI16(p: ptr, off?: usize): number;
    readU32(p: ptr, off?: usize): number;
    readI32(p: ptr, off?: usize): number;
    readF32(p: ptr, off?: usize): number;
    readF64(p: ptr, off?: usize): number;
    readUsize(p: ptr, off?: usize): number;
    writeU8(p: ptr, off: usize, v: number): void;
    writeI8(p: ptr, off: usize, v: number): void;
    writeU16(p: ptr, off: usize, v: number): void;
    writeI16(p: ptr, off: usize, v: number): void;
    writeU32(p: ptr, off: usize, v: number): void;
    writeI32(p: ptr, off: usize, v: number): void;
    writeF32(p: ptr, off: usize, v: number): void;
    writeF64(p: ptr, off: usize, v: number): void;
    writeUsize(p: ptr, off: usize, v: number): void;
    /** One pointer, whole. `readUsize`/`writeUsize` are for numbers: a `ptr` given to `writeUsize` is not what it writes. */
    readPtr(p: ptr, off?: usize): ptr;
    writePtr(p: ptr, off: usize, v: ptr): void;
    copy(dst: ptr, src: ptr, len: usize): void;
    fill(p: ptr, byte: number, len: usize): void;
    /** Where the bytes of a typed array, a `DataView` or an `ArrayBuffer` are, to copy them whole. Good only while VIEW is in use. */
    bytes(view: ArrayBuffer | ArrayBufferView): ptr;
    /**
     * The low 61 bits of a pointer, always a number. A `ptr` is already one, except a
     * word past 61 bits: that one goes whole to memory and to C, and nothing is summed to it.
     */
    addr(p: ptr): usize;
    /**
     * Bytes in a pointer of the compilation target: 4 on ARMv7, 8 on ARM64/x86_64.
     * `readUsize` reads one such word; `writeUsize` always fills 8 bytes (on ARMv7
     * the word plus a zeroed high word), so a 32-bit C pointer field takes `writeU32`.
     */
    wordBytes(): 4 | 8;
  };
}

/** Explicit 32-bit integer arithmetic with wraparound, independent of JS Number operators. */
declare module "native:u32" {
  import type { ptr, usize } from "native:ffi";
  const u32Brand: unique symbol;
  export type U32 = number & { readonly [u32Brand]: "u32" };
  export const u32: {
    /** Accept only finite, integral values in [0, 2^32-1]. */
    from(value: number): U32;
    /** Return the ordinary TypeScript number represented by this word. */
    to(value: U32): number;
    load8(base: ptr, byteOffset: usize): U32;
    load16(base: ptr, byteOffset: usize): U32;
    load(base: ptr, byteOffset: usize): U32;
    store8(base: ptr, byteOffset: usize, value: U32): void;
    store16(base: ptr, byteOffset: usize, value: U32): void;
    store(base: ptr, byteOffset: usize, value: U32): void;
    add(left: U32, right: U32): U32;
    sub(left: U32, right: U32): U32;
    mul(left: U32, right: U32): U32;
    and(left: U32, right: U32): U32;
    or(left: U32, right: U32): U32;
    xor(left: U32, right: U32): U32;
    shl(value: U32, count: U32): U32;
    ushr(value: U32, count: U32): U32;
    eq(left: U32, right: U32): boolean;
    lt(left: U32, right: U32): boolean;
    le(left: U32, right: U32): boolean;
    gt(left: U32, right: U32): boolean;
    ge(left: U32, right: U32): boolean;
  };
}

/**
 * Hardware AES-128 / GHASH / SHA-256 kernels (see
 * packages/ts-native-compiler/src/features/crypto/README.md). Raw, unchecked pointers
 * and byte lengths; calling a kernel while its `has*` is false traps.
 */
declare module "native:crypto" {
  import type { ptr, usize } from "native:ffi";
  export const crypto: {
    /** AES rounds and 64x64 carry-less multiply are both available. */
    hasAes(): boolean;
    hasSha256(): boolean;
    /** 16-byte key -> 176-byte FIPS-197 schedule. */
    aes128ExpandKey(key: ptr, schedule: ptr): void;
    aes128EncryptBlock(schedule: ptr, input: ptr, output: ptr): void;
    /** In-place CTR; big-endian 32-bit counter in counter[12..16], advanced and written back. */
    aes128Ctr(schedule: ptr, counter: ptr, data: ptr, length: usize): void;
    /** acc <- (acc xor X_i) * H per 16-byte block; the last partial block is zero-padded. */
    ghash(h: ptr, acc: ptr, data: ptr, length: usize): void;
    /** Compresses `blocks` 64-byte blocks into the big-endian 32-byte state. */
    sha256Blocks(state: ptr, data: ptr, blocks: usize): void;
  };

  // Node's API (lib/crypto.js): woven only when one of these is imported.
  import { Buffer } from "native:buffer";
  export type BinaryLike = string | Uint8Array;
  export type BinaryToTextEncoding = "base64" | "base64url" | "hex" | "binary";
  export type CharacterEncoding = "utf8" | "utf-8" | "utf16le" | "utf-16le" | "latin1";
  export type LegacyCharacterEncoding = "ascii" | "binary" | "ucs2" | "ucs-2";
  export type Encoding = BinaryToTextEncoding | CharacterEncoding | LegacyCharacterEncoding;
  export interface HashOptions { outputLength?: number; }
  /** md5, sha1, sha256, sha384, sha512 (also as SHA256, RSA-SHA256, sha-256). */
  export class Hash {
    private constructor();
    update(data: BinaryLike): this;
    update(data: string, inputEncoding: Encoding): this;
    digest(): Buffer;
    digest(encoding: BinaryToTextEncoding): string;
    digest(encoding?: string): string | Buffer;
    copy(options?: HashOptions): Hash;
  }
  export class Hmac {
    private constructor();
    update(data: BinaryLike): this;
    update(data: string, inputEncoding: Encoding): this;
    digest(): Buffer;
    digest(encoding: BinaryToTextEncoding): string;
    digest(encoding?: string): string | Buffer;
  }
  /** A certificate's public key (type, asymmetricKeyType, asymmetricKeyDetails; no export yet). */
  export class KeyObject {
    private constructor();
    readonly type: "public" | "private" | "secret";
    readonly asymmetricKeyType?: "rsa" | "rsa-pss" | "dsa" | "ec" | "ed25519" | "ed448" | "x25519" | "x448";
    readonly asymmetricKeyDetails?: { modulusLength?: number; namedCurve?: string };
  }
  export interface X509CheckOptions {
    subject?: "always" | "default" | "never";
    wildcards?: boolean;
    partialWildcards?: boolean;
    multiLabelWildcards?: boolean;
    singleLabelSubdomains?: boolean;
  }
  /** PEM (the first CERTIFICATE block) or DER. */
  export class X509Certificate {
    constructor(buffer: string | Uint8Array);
    get ca(): boolean;
    get fingerprint(): string;
    get fingerprint256(): string;
    get fingerprint512(): string;
    get infoAccess(): string | undefined;
    get issuer(): string;
    get issuerCertificate(): X509Certificate | undefined;
    /** The extended key usages. */
    get keyUsage(): string[] | undefined;
    get publicKey(): KeyObject;
    get raw(): Buffer;
    get serialNumber(): string;
    get subject(): string;
    get subjectAltName(): string | undefined;
    get validFrom(): string;
    get validTo(): string;
    get validFromDate(): import("native:date").Date;
    get validToDate(): import("native:date").Date;
    checkHost(name: string, options?: X509CheckOptions): string | undefined;
    checkIP(ip: string): string | undefined;
    checkIssued(otherCert: X509Certificate): boolean;
    toJSON(): string;
    toLegacyObject(): import("native:tls").PeerCertificate;
    toString(): string;
  }
  /** aes-128-gcm (12-byte IV); update/final/setAAD/getAuthTag/setAuthTag as Node's. */
  export class Cipheriv {
    private constructor();
    update(data: BinaryLike): Buffer;
    update(data: string, inputEncoding: Encoding): Buffer;
    update(data: BinaryLike, inputEncoding: Encoding | undefined, outputEncoding: Encoding): string;
    final(): Buffer;
    final(outputEncoding: BufferEncodingName): string;
    setAAD(buffer: Uint8Array, options?: { plaintextLength?: number }): this;
    setAutoPadding(autoPadding?: boolean): this;
    getAuthTag(): Buffer;
    setAuthTag(tag: Uint8Array): this;
  }
  export type Decipheriv = Cipheriv;
  type BufferEncodingName = "hex" | "base64" | "base64url" | "latin1" | "binary" | "utf8" | "utf-8";
  export function createCipheriv(algorithm: string, key: BinaryLike, iv: BinaryLike, options?: unknown): Cipheriv;
  export function createDecipheriv(algorithm: string, key: BinaryLike, iv: BinaryLike, options?: unknown): Decipheriv;
  export function getCiphers(): string[];
  export interface RsaPublicKey {
    key: string | Uint8Array;
    /** constants.RSA_PKCS1_OAEP_PADDING (default), RSA_PKCS1_PADDING or RSA_NO_PADDING. */
    padding?: number;
  }
  /** A certificate, PUBLIC KEY or RSA PUBLIC KEY (PEM); 2048–4096-bit RSA. */
  export function publicEncrypt(key: RsaPublicKey | string | Uint8Array, buffer: Uint8Array | string): Buffer;
  /** PEM PRIVATE KEY (PKCS#8) or RSA PRIVATE KEY (PKCS#1), 2048–4096 bits; `padding` only RSA_PKCS1_PADDING. */
  export type RsaSignKey = string | Uint8Array | { key: string | Uint8Array; padding?: number };
  /** RSA PKCS#1 v1.5 with SHA-256 (JWT's RS256): update() then sign(), once. */
  export class Sign {
    private constructor();
    update(data: string | Uint8Array): this;
    update(data: string, inputEncoding: Encoding): this;
    sign(privateKey: RsaSignKey): Buffer;
    sign(privateKey: RsaSignKey, outputEncoding: BufferEncodingName): string;
  }
  /** The key is a certificate, PUBLIC KEY or RSA PUBLIC KEY (PEM). */
  export class Verify {
    private constructor();
    update(data: string | Uint8Array): this;
    update(data: string, inputEncoding: Encoding): this;
    verify(publicKey: RsaSignKey, signature: Uint8Array): boolean;
    verify(publicKey: RsaSignKey, signature: string, signatureEncoding: Encoding): boolean;
  }
  /** "RSA-SHA256" or "sha256"; another digest throws ERR_CRYPTO_INVALID_DIGEST. */
  export function createSign(algorithm: string): Sign;
  export function createVerify(algorithm: string): Verify;
  export function createHash(algorithm: string, options?: HashOptions): Hash;
  export function createHmac(algorithm: string, key: BinaryLike): Hmac;
  export function getHashes(): string[];
  export function randomBytes(size: number): Buffer;
  export function randomBytes(size: number, callback: (err: Error | null, buf: Buffer) => void): void;
  export interface RandomUUIDOptions { disableEntropyCache?: boolean; }
  export function randomUUID(options?: RandomUUIDOptions): string;
  export function randomInt(max: number): number;
  export function randomInt(min: number, max: number): number;
  export function randomInt(max: number, callback: (err: Error | null, value: number) => void): void;
  export function randomInt(min: number, max: number, callback: (err: Error | null, value: number) => void): void;
  /** Each parameter has a short and a long name; giving both throws. 0 or absent is the default. */
  export interface ScryptOptions {
    /** A power of two; 16384 by default. */
    N?: number;
    cost?: number;
    /** 8 by default. */
    r?: number;
    blockSize?: number;
    /** 1 by default. */
    p?: number;
    parallelization?: number;
    /** Bytes the derivation may use; 32 MB by default. */
    maxmem?: number;
  }
  /** RFC 7914. Blocks the thread and uses 128 * N * r bytes while it runs (16 MB with the defaults). */
  export function scryptSync(password: BinaryLike, salt: BinaryLike, keylen: number, options?: ScryptOptions): Buffer;
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
  /** 0: no FIPS provider. */
  export function getFips(): number;
  /** Node's constants: every name is a number but the two cipher lists, which are strings. */
  export const constants: { readonly defaultCoreCipherList: string; readonly defaultCipherList: string } & { readonly [name: string]: number };
  const nodeCrypto: {
    Hash: typeof Hash;
    Cipheriv: typeof Cipheriv;
    createCipheriv: typeof createCipheriv;
    createDecipheriv: typeof createDecipheriv;
    getCiphers: typeof getCiphers;
    publicEncrypt: typeof publicEncrypt;
    Sign: typeof Sign;
    Verify: typeof Verify;
    createSign: typeof createSign;
    createVerify: typeof createVerify;
    KeyObject: typeof KeyObject;
    X509Certificate: typeof X509Certificate;
    Hmac: typeof Hmac;
    createHash: typeof createHash;
    createHmac: typeof createHmac;
    getHashes: typeof getHashes;
    randomBytes: typeof randomBytes;
    randomUUID: typeof randomUUID;
    randomInt: typeof randomInt;
    scryptSync: typeof scryptSync;
    timingSafeEqual: typeof timingSafeEqual;
    getFips: typeof getFips;
    constants: typeof constants;
  };
  export default nodeCrypto;
}

declare module "native:ffi" {
  /** An address of C: a number. The null pointer is `0`, never `null`. */
  export type ptr<T = unknown> = number;
  export type opaque<T extends string = string> = number;
  export type voidptr = ptr<"void">;
  export type usize = number;
  export type isize = number;
  export type u8 = number;
  export type u16 = number;
  export type u32 = number;
  export type i8 = number;
  export type i16 = number;
  export type i32 = number;
  /** Opaque exact signed/unsigned 64-bit values returned by native FFI. */
  const foreignInteger64Brand: unique symbol;
  export interface i64 { readonly [foreignInteger64Brand]: "i64"; }
  export interface u64 { readonly [foreignInteger64Brand]: "u64"; }
  export type f32 = number;
  export type f64 = number;
  export type utf8 = string;
  export type JNIEnv = opaque<"JNIEnv">;
  export type Vm = opaque<"jvm:vm">;
  export type JavaVM = Vm;
  export type jobject = opaque<"jobject">;
  export type jclass = opaque<"jclass">;
  export type jstring = opaque<"jstring">;
  export type jarray = opaque<"jarray">;
  export type jobjectArray = opaque<"jobjectArray">;
  export type jbyteArray = opaque<"jbyteArray">;
  export type jshortArray = opaque<"jshortArray">;
  export type jcharArray = opaque<"jcharArray">;
  export type jintArray = opaque<"jintArray">;
  export type jlongArray = opaque<"jlongArray">;
  export type jfloatArray = opaque<"jfloatArray">;
  export type jdoubleArray = opaque<"jdoubleArray">;
  export type jbooleanArray = opaque<"jbooleanArray">;
  export type jmethodID = opaque<"jmethodID">;
  export type jfieldID = opaque<"jfieldID">;
  export type jboolean = number;
  export type jbyte = number;
  export type jchar = number;
  export type jshort = number;
  export type jint = number;
  export type jlong = bigint;
  export type jfloat = number;
  export type jdouble = number;
  export type jsize = jint;
  export type AAssetManager = opaque<"AAssetManager">;
  export type ANativeWindow = opaque<"ANativeWindow">;
  export type EGLDisplay = opaque<"EGLDisplay">;
  export type EGLSurface = opaque<"EGLSurface">;
  export type EGLContext = opaque<"EGLContext">;
  export type EGLConfig = opaque<"EGLConfig">;
  export type EGLNativeWindowType = opaque<"EGLNativeWindowType">;
  export type EGLNativeDisplayType = opaque<"EGLNativeDisplayType">;
  export type EGLBoolean = number;
  export type EGLenum = number;
  export type EGLint = number;
  export type GLenum = number;
  export type GLuint = number;
  export type GLint = number;
  export type GLsizei = number;
  export type GLboolean = number;
  export type GLfloat = number;
  export type GLsizeiptr = bigint;
  export type GLintptr = bigint;
  export type GLbitfield = number;
  export type GLchar = number;

  export interface ForeignLibrary {
    /** Fixed TS signature; optional named C prefix for integer/pointer variadics on LP64 POSIX. */
    fn<T extends Function>(symbol: string, options?: { variadicFixedArity: number }): T;
    var<T>(symbol: string): T;
  }

  export interface ForeignTable {
    /**
     * `jni`/`jvm`: nome canonico do catalogo. `vtable`: indice literal do slot (metodo COM
     * ou virtual C++); o parametro `receiver` da assinatura e o `this` e deve ser `ptr`.
     */
    fn<T extends Function>(symbolOrSlot: string | number): T;
    var<T>(symbol: string): T;
  }

  export interface ForeignStruct<T> {
    readonly __foreignStruct?: T;
  }

  export interface ForeignArrayType<T> {
    readonly __foreignArray?: T;
  }

  export interface ForeignType<T> {
    readonly __foreignType?: T;
  }

  export const foreign: {
    /** Compile-time C-ABI invoker. The first call argument is the native function address. */
    indirect<T extends (...args: any[]) => any>(): (address: ptr, ...args: Parameters<T>) => ReturnType<T>;
    lib(name: string, options?: { abi?: string }): ForeignLibrary;
    table(
      name: string,
      options: { abi?: string; receiver: number },
    ): ForeignTable;
    struct<T>(): ForeignStruct<T>;
    array<T>(
      element: ForeignType<T> | ForeignStruct<T>,
      length?: number,
    ): ForeignArrayType<T>;
    /** Address of a top-level function registered with abi.c, as a raw usize (e.g. a pthread start_routine). */
    addressOf(fn: (...args: never[]) => unknown): usize;
    /** Address of an extern symbol (function or data) as a raw usize. */
    symbolAddress(name: string): usize;
  };

  /**
   * Native function ABIs. `abi.c(fn)` makes a top-level function a raw C-ABI
   * export: it is called with the C calling convention (raw scalar args in the
   * argument registers, no TS env), and its name becomes the exported symbol.
   * Params/return must be FFI scalars or pointers (no string/array). Such a
   * function must not allocate TS heap or retain TS values when used as a
   * foreign-thread entry.
   */
  export const abi: {
    /** Value ABI used by native runtime exports; optional flags describe raw words. */
    (kind: "value", ...flags: ("raw-return" | "raw-param")[]): (target: (...args: never[]) => unknown) => void;
    /**
     * Register a named top-level function of the same module as a C ABI export,
     * with a top-level statement right after it: `abi.c(worker);`. Replaces the
     * removed `@abi("c")`.
     */
    c<A extends Array<number | boolean>, R extends number | boolean | void>(fn: (...args: A) => R): void;
  };
}

declare module "native:jni" {
  /**
   * Minimal future-facing JVM interop surface.
   * Type-only in the current phase; higher-level host APIs should wrap this module.
   */
  export type Utf8 = import("native:ffi").utf8;
  export type Vm = import("native:ffi").opaque<"jvm:vm">;
  export type Env = import("native:ffi").opaque<"jvm:env">;
  export type JNIEnv = Env;
  export type JInt = number;
  export type jint = number;
  export type JSize = JInt;
  export type jsize = jint;
  export type JBoolean = boolean;
  export type jboolean = boolean;
  export type JLong = bigint;
  export type jlong = bigint;
  export type JFloat = number;
  export type jfloat = number;
  export type JDouble = number;
  export type jdouble = number;
  export type jbyte = number;
  export type jshort = number;
  export type jchar = number;

  export type ObjectRef<T = unknown> = import("native:ffi").opaque<"jvm:object"> & {
    readonly __jvmObjectBrand?: T;
  };
  export type jobject = ObjectRef;
  export type ClassRef<T = unknown> = import("native:ffi").opaque<"jvm:class"> & {
    readonly __jvmClassBrand?: T;
  };
  export type jclass = ClassRef;
  export type StringRef = ObjectRef<string> & {
    readonly __jvmStringBrand?: true;
  };
  export type JString = StringRef;
  export type jstring = StringRef;
  export type ArrayRef<T = unknown> = ObjectRef<T> & {
    readonly __jvmArrayBrand?: true;
  };
  export type JArray<T = unknown> = ArrayRef<T>;
  export type JObjectArray<T = unknown> = ArrayRef<T>;
  export type JByteArray = ArrayRef<"byte">;
  export type JShortArray = ArrayRef<"short">;
  export type JCharArray = ArrayRef<"char">;
  export type JIntArray = ArrayRef<"int">;
  export type JLongArray = ArrayRef<"long">;
  export type JFloatArray = ArrayRef<"float">;
  export type JDoubleArray = ArrayRef<"double">;
  export type JBooleanArray = ArrayRef<"boolean">;
  export type jarray = ArrayRef;
  export type jobjectArray = JObjectArray;
  export type jbyteArray = JByteArray;
  export type jshortArray = JShortArray;
  export type jcharArray = JCharArray;
  export type jintArray = JIntArray;
  export type jlongArray = JLongArray;
  export type jfloatArray = JFloatArray;
  export type jdoubleArray = JDoubleArray;
  export type jbooleanArray = JBooleanArray;
  export type ThrowableRef = ObjectRef & {
    readonly __jvmThrowableBrand?: true;
  };
  export type jmethodID = import("native:ffi").opaque<"jvm:method">;
  export type jfieldID = import("native:ffi").opaque<"jvm:field">;

  export type MethodHandle<Fn extends Function = (...args: never[]) => unknown> =
    import("native:ffi").opaque<"jvm:method"> & {
      readonly __jvmMethodBrand?: Fn;
    };
  export type StaticMethodHandle<Fn extends Function = (...args: never[]) => unknown> =
    import("native:ffi").opaque<"jvm:static-method"> & {
      readonly __jvmStaticMethodBrand?: Fn;
    };
  export type FieldHandle<T = unknown> = import("native:ffi").opaque<"jvm:field"> & {
    readonly __jvmFieldBrand?: T;
  };
  export type StaticFieldHandle<T = unknown> = import("native:ffi").opaque<"jvm:static-field"> & {
    readonly __jvmStaticFieldBrand?: T;
  };

  export type Local<T extends ObjectRef = ObjectRef> = T & {
    readonly __jvmRefScopeBrand?: "local";
  };
  export type Global<T extends ObjectRef = ObjectRef> = T & {
    readonly __jvmRefScopeBrand?: "global";
  };
  export type WeakGlobal<T extends ObjectRef = ObjectRef> = T & {
    readonly __jvmRefScopeBrand?: "weak-global";
  };

  /** Options for @jni.method decorator. */
  export type JniMethodOptions = {
    /** "implicit" (default): JNIEnv* and jobject/jclass are hidden from the method body.
     *  "explicit": the method body declares env and obj/cls as its first two parameters. */
    args?: "implicit" | "explicit";
  };

  /**
   * Compile-time decorator surface for native:jni class bindings.
   * Decorating a class with @jni.class(fqcn) and its methods with @jni.method()
   * causes the compiler to synthesize Java_* JNI export functions from the method bodies.
   * No runtime __decorate is emitted; all decorator logic is resolved at compile time.
   */
  export const jni: {
    /** Marks the class as a flat JNI binding container for the given fully-qualified class name. */
    class(fqcn: string): (
      value: abstract new (...args: never[]) => unknown,
      context: ClassDecoratorContext
    ) => void;
    /** Marks a method as a JNI export entry point. */
    method(options?: JniMethodOptions): (
      value: (this: unknown, ...args: never[]) => unknown,
      context: ClassMethodDecoratorContext
    ) => void;
  };
}

declare module "native:ts" {
  /** [stable-feature-api] Returns the code-unit length of a runtime string. */
  export function __ntsc_string_length_native(value: string): number;
  /** [stable-feature-api] Returns the UTF-8 byte length of a runtime string. */
  export function __ntsc_string_byte_length_native(value: string): number;
  /** [stable-feature-api] Reads the i-th UTF-8 BYTE (0-255) of a runtime string, bounds-checked against the byte length; out-of-range returns NaN. */
  export function __ntsc_string_byte_at_native(value: string, index: number): number;
  /** [internal-abi-bridge] Collection hash over the stored UTF-8 bytes, before bucket mixing. */
  export function __ntsc_string_hash_bytes_native(value: string): number;
  /** [stable-feature-api] Builds a runtime string from a single code unit. */
  export function __ntsc_string_from_code_unit_native(code: number): string;
  /** [stable-feature-api] Returns a sliced runtime string. */
  export function __ntsc_string_slice_native(value: string, start: number, end: number): string;
  /** A string with a copy of `length` bytes at `address` (from mem.addr). */
  /** With the address 0, the text has `length` bytes for the caller to write before anybody reads it. */
  export function __ntsc_string_from_bytes_native(address: number, length: number): string;
  /** Counts the characters again of text written in the room that `from_bytes(0, length)` gave. */
  export function __ntsc_string_seal_native(value: string): string;
  /** The text as it leaves the program: U+FFFD in place of each half of a surrogate pair. */
  export function __ntsc_string_out_native(value: string): string;
  /** The address of a string's UTF-8 bytes (read-only), for mem.* reads and copies. */
  export function __ntsc_string_data_address_native(value: string): number;
  /** [stable-feature-api] Finds the first occurrence of `search` in `value`. */
  export function __ntsc_string_index_of_native(
    value: string,
    search: string,
    position?: number,
  ): number;
  /** [stable-feature-api] Finds the last occurrence of `search` in `value`. */
  export function __ntsc_string_last_index_of_native(
    value: string,
    search: string,
    position?: number,
  ): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.length`. */
  export function __ntsc_string_length_api(value: string): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.charCodeAt`. */
  export function __ntsc_string_char_code_at_api(value: string, index?: number): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.byteLength`. */
  export function __ntsc_string_byte_length_api(value: string): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.byteAt`. */
  export function __ntsc_string_byte_at_api(value: string, index?: number): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.byteSlice`. */
  export function __ntsc_string_byte_slice_api(value: string, start?: number, end?: number): string;
  /** [compiler-lowered-api] Canonical native:string helper for `.byteIndexOf`. */
  export function __ntsc_string_byte_index_of_api(value: string, search: string, position?: number): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.byteLastIndexOf`. */
  export function __ntsc_string_byte_last_index_of_api(value: string, search: string, position?: number): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.charAt`. */
  export function __ntsc_string_char_at_api(value: string, index?: number): string;
  /** [compiler-lowered-api] Canonical native:string helper for `.slice`. */
  export function __ntsc_string_slice_api(value: string, start?: number, end?: number): string;
  /** [compiler-lowered-api] Canonical native:string helper for `.substring`. */
  export function __ntsc_string_substring_api(
    value: string,
    start?: number,
    end?: number,
  ): string;
  /** [compiler-lowered-api] Canonical native:string helper for `.indexOf`. */
  export function __ntsc_string_index_of_api(
    value: string,
    search: string,
    position?: number,
  ): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.lastIndexOf`. */
  export function __ntsc_string_last_index_of_api(
    value: string,
    search: string,
    position?: number,
  ): number;
  /** [compiler-lowered-api] Canonical native:string helper for `.startsWith`. */
  export function __ntsc_string_starts_with_api(
    value: string,
    search: string,
    position?: number,
  ): boolean;
  /** [compiler-lowered-api] Canonical native:string helper for `.endsWith`. */
  export function __ntsc_string_ends_with_api(
    value: string,
    search: string,
    endPosition?: number,
  ): boolean;
  /** [compiler-lowered-api] Canonical native:string helper for `.includes`. */
  export function __ntsc_string_includes_api(
    value: string,
    search: string,
    position?: number,
  ): boolean;

  /** [stable-feature-api] Canonical native:json stringify entrypoint. */
  export function __ntsc_json_stringify_api(value: unknown): string;
  /** [stable-feature-api] Extended native:json stringify entrypoint with replacer/space. */
  export function __ntsc_json_stringify_extended_api(
    value: unknown,
    replacer?: unknown,
    space?: unknown,
  ): string;
  /** [stable-feature-api] Canonical native:json parse entrypoint. */
  export function __ntsc_json_parse_api<T = unknown>(text: string): T;
  /** [stable-feature-api] Dynamic native:json parse entrypoint with reviver. */
  export function __ntsc_json_parse_reviver_api<T = unknown>(
    text: string,
    reviver: (key: string, value: unknown) => unknown,
  ): T;
  /** [internal-abi-bridge] Native fast path for JSON.parse<T> on closed typed schemas. */
  export function __ntsc_json_parse_typed_native<T = unknown>(text: string, schemaBlob: string): T;
  /** [stable-feature-api] Quotes a string using the native:json subset. */
  export function __ntsc_json_quote_string_api(value: string): string;
  /** [stable-feature-api] Fails stringify for unsupported top-level values. */
  export function __ntsc_json_stringify_fail_api(): string;
  /** [internal-abi-bridge] Classifies a runtime value for the extended JSON helpers. */
  export function __ntsc_json_value_kind_api(value: unknown): number;
  /** [internal-abi-bridge] Enumerates own keys for canonical heap objects as a runtime string array. */
  export function __ntsc_json_object_keys_api(value: unknown): string[];
  /** [internal-abi-bridge] Reads a dynamic property from a canonical heap object. */
  export function __ntsc_json_plain_get_property_api<T = unknown>(value: unknown, key: string): T;
  /** [internal-abi-bridge] Whether a value is a heap object allocated with T's typed layout (no read by name). */
  export function __ntsc_layout_is_native<T>(value: unknown): value is T;
  /** [internal-abi-bridge] Writes a dynamic property into a canonical heap object. */
  export function __ntsc_json_plain_set_property_api(
    value: unknown,
    key: string,
    nextValue: unknown,
  ): unknown;
  /** [internal-abi-bridge] Reads a dynamic index from a canonical heap array. */
  export function __ntsc_json_plain_get_index_api(value: unknown, index: number): unknown;

  /** [stable-feature-api] Boxed-number add used by performance/json runtimes. */
  export function __ntsc_number_add_native(a: number, b: number): number;
  /** [stable-feature-api] Boxed-number subtraction used by performance/json runtimes. */
  export function __ntsc_number_sub_native(a: number, b: number): number;
  /** [stable-feature-api] Boxed-number multiplication used by performance/json runtimes. */
  export function __ntsc_number_mul_native(a: number, b: number): number;
  /** [stable-feature-api] Boxed-number division used by performance/json runtimes. */
  export function __ntsc_number_div_native(a: number, b: number): number;
  /** [stable-feature-api] Boxed-number comparison used by feature runtimes. */
  export function __ntsc_number_lt_native(a: number, b: number): boolean;
  /** [stable-feature-api] Boxed-number comparison used by feature runtimes. */
  export function __ntsc_number_le_native(a: number, b: number): boolean;
  /** [stable-feature-api] Boxed-number comparison used by feature runtimes. */
  export function __ntsc_number_gt_native(a: number, b: number): boolean;
  /** [stable-feature-api] Boxed-number comparison used by feature runtimes. */
  export function __ntsc_number_ge_native(a: number, b: number): boolean;
  /** [stable-feature-api] Converts integral boxed-number values back to tagged ints. */
  export function __ntsc_number_normalize_int_native(value: number): number;
  /** [stable-feature-api] Converts a boxed number into string. */
  export function __ntsc_number_to_string_native(value: number): string;
  /** [compiler-lowered-api] Value strict equality helper. */
  export function __ntsc_value_strict_eq_native(a: unknown, b: unknown): boolean;
  /** [compiler-lowered-api] Value strict inequality helper. */
  export function __ntsc_value_strict_ne_native(a: unknown, b: unknown): boolean;

  /** [stable-feature-api] Monotonic performance clock. */
  export function __ntsc_perf_now_native(): number;
  /** [stable-feature-api] Captured realtime origin for performance. */
  export function __ntsc_perf_time_origin_native(): number;
  /** [compiler-lowered-api] Current monotonic value used by native:performance. */
  export function __ntsc_perf_now_value(): number;
  /** [compiler-lowered-api] Looks up an existing performance mark. */
  export function __ntsc_perf_find_mark(name: string): number;
  /** [compiler-lowered-api] Canonical `performance.now()` helper. */
  export function __ntsc_perf_api_now(): number;
  /** [compiler-lowered-api] Canonical `performance.mark()` helper. */
  export function __ntsc_perf_api_mark(name: string): void;
  /** [compiler-lowered-api] Canonical `performance.measure()` helper. */
  export function __ntsc_perf_api_measure(
    name: string,
    startMark?: string,
    endMark?: string,
  ): void;
  /** [compiler-lowered-api] Canonical `performance.clearMarks()` helper. */
  export function __ntsc_perf_api_clear_marks(name?: string): void;
  /** [compiler-lowered-api] Canonical `performance.clearMeasures()` helper. */
  export function __ntsc_perf_api_clear_measures(name?: string): void;
  /** [compiler-lowered-api] Canonical `performance.getEntries()` helper. */
  export function __ntsc_perf_api_get_entries(): unknown[];
  /** [compiler-lowered-api] Canonical `performance.getEntriesByType()` helper. */
  export function __ntsc_perf_api_get_entries_by_type(entryType: string): unknown[];
  /** [compiler-lowered-api] Canonical `performance.getEntriesByName()` helper. */
  export function __ntsc_perf_api_get_entries_by_name(
    name: string,
    entryType?: string,
  ): unknown[];
  /** [internal-abi-bridge] Deferred observer flush hook injected by the emitter. */
  export function __ntsc_performance_tick(): void;

  /** [compiler-lowered-api] Native array push intrinsic expanded inline by the emitter. */
  export function __ntsc_array_push_native(array: unknown, value: unknown): unknown;
  /** [internal-abi-bridge] Address of a heap Value (object, string, array) as a usize. */
  export function __ntsc_mem_value_address_native(value: unknown): number;
  export function __ntsc_mem_heap_block_native(bytes: number): unknown;
  /** [compiler-lowered-api] Native array pop intrinsic expanded inline by the emitter. */
  export function __ntsc_array_pop_native(array: unknown): unknown;
  /** [compiler-lowered-api] `array[index]` read inline (integer index, undefined outside the bounds); the array is trusted. */
  export function __ntsc_array_at_native<T>(array: readonly T[], index: number): T | undefined;
  /** [compiler-lowered-api] `array[index] = value` inline for an index in [0, size) (no growth; outside, nothing is written). */
  export function __ntsc_array_set_native<T>(array: T[], index: number, value: T): void;
  /** [compiler-lowered-api] Native dense array splice with real removed-array result. */
  export function __ntsc_array_splice_native(array: unknown, start?: number, deleteCount?: number, ...items: unknown[]): unknown[];
  /** [compiler-lowered-api] `Array.isArray`: true for an array Value. */
  export function __ntsc_array_is_array(value: unknown): value is unknown[];

  /** [compiler-lowered-api] Allocates an async frame with a fixed slot count. */
  export function __ntsc_async_alloc_frame(slotCount: number): unknown;
  /** [compiler-lowered-api] Loads a slot from an async frame. */
  export function __ntsc_frame_load(frame: unknown, slot: number): unknown;
  /** [compiler-lowered-api] Stores a slot into an async frame. */
  export function __ntsc_frame_store(frame: unknown, slot: number, value: unknown): unknown;
  /** [compiler-lowered-api] True when a value is an async task (an AsyncFrame). */
  export function __ntsc_async_is_task(value: unknown): boolean;

  /** [compiler-lowered-api] Constructs a native:map runtime object. */
  export function __ntsc_map_new(iterable?: unknown): unknown;
  /** [compiler-lowered-api] Returns the size of a native:map runtime object. */
  export function __ntsc_map_size(map: unknown): number;
  /** [compiler-lowered-api] Sets a key/value pair in native:map. */
  export function __ntsc_map_set(map: unknown, key: unknown, value: unknown): unknown;
  /** [compiler-lowered-api] Gets a value from native:map. */
  export function __ntsc_map_get(map: unknown, key: unknown): unknown;
  /** [compiler-lowered-api] Checks key presence in native:map. */
  export function __ntsc_map_has(map: unknown, key: unknown): boolean;
  /** [compiler-lowered-api] Deletes a key from native:map. */
  export function __ntsc_map_delete(map: unknown, key: unknown): boolean;
  /** [compiler-lowered-api] Clears native:map. */
  export function __ntsc_map_clear(map: unknown): void;
  /** [compiler-lowered-api] Creates a keys iterator for native:map. */
  export function __ntsc_map_keys(map: unknown): unknown;
  /** [compiler-lowered-api] Creates a values iterator for native:map. */
  export function __ntsc_map_values(map: unknown): unknown;
  /** [compiler-lowered-api] The values of a native:map or of its iterator, as an array. */
  export function __ntsc_map_to_array(source: unknown): unknown;
  export function __ntsc_map_is_map(value: unknown): boolean;
  /** [compiler-lowered-api] Whether a native:map iterator has a value left. */
  export function __ntsc_map_iter_more(iterator: unknown): boolean;
  /** [compiler-lowered-api] The next value of a native:map iterator, which moves past it. */
  export function __ntsc_map_iter_take(iterator: unknown): unknown;
  /** [compiler-lowered-api] Creates an entries iterator for native:map. */
  export function __ntsc_map_entries(map: unknown): unknown;
  /** [compiler-lowered-api] Runs `forEach` on native:map. */
  export function __ntsc_map_forEach(map: unknown, callback: unknown): void;
  /** [compiler-lowered-api] Checks whether a native:map iterator is done. */
  export function __ntsc_map_iter_done(iter: unknown, index: number): boolean;
  /** [compiler-lowered-api] Reads the current native:map iterator value. */
  export function __ntsc_map_iter_value(iter: unknown, index: number): unknown;
  /** [compiler-lowered-api] Advances the native:map iterator index. */
  export function __ntsc_map_iter_next_index(iter: unknown, index: number): number;

  /** [compiler-lowered-api] Constructs a native:set runtime object. */
  export function __ntsc_set_new(iterable?: unknown): unknown;
  /** [compiler-lowered-api] Returns the size of a native:set runtime object. */
  export function __ntsc_set_size(set: unknown): number;
  /** [compiler-lowered-api] Adds a value to native:set. */
  export function __ntsc_set_add(set: unknown, value: unknown): unknown;
  /** [compiler-lowered-api] Checks value presence in native:set. */
  export function __ntsc_set_has(set: unknown, value: unknown): boolean;
  /** [compiler-lowered-api] Deletes a value from native:set. */
  export function __ntsc_set_delete(set: unknown, value: unknown): boolean;
  /** [compiler-lowered-api] Clears native:set. */
  export function __ntsc_set_clear(set: unknown): void;
  /** [compiler-lowered-api] Creates a keys iterator for native:set. */
  export function __ntsc_set_keys(set: unknown): unknown;
  /** [compiler-lowered-api] Creates a values iterator for native:set. */
  export function __ntsc_set_values(set: unknown): unknown;
  /** [compiler-lowered-api] The values of a native:set or of its iterator, as an array. */
  export function __ntsc_set_to_array(source: unknown): unknown;
  export function __ntsc_set_is_set(value: unknown): boolean;
  /** [compiler-lowered-api] Whether a native:set iterator has a value left. */
  export function __ntsc_set_iter_more(iterator: unknown): boolean;
  /** [compiler-lowered-api] The next value of a native:set iterator, which moves past it. */
  export function __ntsc_set_iter_take(iterator: unknown): unknown;
  /** [compiler-lowered-api] Creates an entries iterator for native:set. */
  export function __ntsc_set_entries(set: unknown): unknown;
  /** [compiler-lowered-api] Runs `forEach` on native:set. */
  export function __ntsc_set_forEach(set: unknown, callback: unknown): void;
  /** [compiler-lowered-api] Checks whether a native:set iterator is done. */
  export function __ntsc_set_iter_done(iter: unknown, index: number): boolean;
  /** [compiler-lowered-api] Reads the current native:set iterator value. */
  export function __ntsc_set_iter_value(iter: unknown, index: number): unknown;
  /** [compiler-lowered-api] Advances the native:set iterator index. */
  export function __ntsc_set_iter_next_index(iter: unknown, index: number): number;

  /** [stable-feature-api] Returns current time in milliseconds. */
  export function __ntsc_time_now_native(): number;
  /** [stable-feature-api] Returns canonical NaN for time APIs. */
  export function __ntsc_time_nan_native(): number;
  /** [stable-feature-api] Parses a date/time string in the current native:time subset. */
  export function __ntsc_time_parse_native(text: unknown): number;
  /** [stable-feature-api] Formats milliseconds as ISO string. */
  export function __ntsc_time_to_iso_native(ms: number): string;
  /** [stable-feature-api] Formats milliseconds as UTC string. */
  export function __ntsc_time_to_utc_string_native(ms: number): string;
  /** [stable-feature-api] Formats milliseconds as local string. */
  export function __ntsc_time_to_local_string_native(ms: number): string;
  /** [stable-feature-api] Formats milliseconds as date string. */
  export function __ntsc_time_to_date_string_native(ms: number): string;
  /** [stable-feature-api] Formats milliseconds as time string. */
  export function __ntsc_time_to_time_string_native(ms: number): string;
  /** [stable-feature-api] Formats milliseconds as locale string. */
  export function __ntsc_time_to_locale_string_native(ms: number): string;
  /** [stable-feature-api] Formats milliseconds as locale date string. */
  export function __ntsc_time_to_locale_date_string_native(ms: number): string;
  /** [stable-feature-api] Formats milliseconds as locale time string. */
  export function __ntsc_time_to_locale_time_string_native(ms: number): string;
  /** [stable-feature-api] Reads a time part in local or UTC mode. */
  export function __ntsc_time_get_part_native(ms: number, part: number, utc: number): number;
  /** [stable-feature-api] Reads timezone offset in minutes. */
  export function __ntsc_time_get_timezone_offset_native(ms: number): number;
  /** [stable-feature-api] Builds UTC milliseconds from parts. */
  export function __ntsc_time_utc_from_parts_native(
    year: number,
    month: number,
    day: number,
    hours: number,
    minutes: number,
    seconds: number,
    milliseconds: number,
  ): number;
  /** [stable-feature-api] Builds local milliseconds from parts. */
  export function __ntsc_time_local_from_parts_native(
    year: number,
    month: number,
    day: number,
    hours: number,
    minutes: number,
    seconds: number,
    milliseconds: number,
  ): number;
  /** [internal-abi-bridge] Direct UTC full-year getter expanded by the emitter. */
  export function __ntsc_time_get_utc_full_year_native(ms: number): number;
  /** [internal-abi-bridge] Direct UTC month getter expanded by the emitter. */
  export function __ntsc_time_get_utc_month_native(ms: number): number;
  /** [internal-abi-bridge] Direct UTC date getter expanded by the emitter. */
  export function __ntsc_time_get_utc_date_native(ms: number): number;
  /** [internal-abi-bridge] Direct UTC hour getter expanded by the emitter. */
  export function __ntsc_time_get_utc_hours_native(ms: number): number;
  /** [internal-abi-bridge] Direct UTC minute getter expanded by the emitter. */
  export function __ntsc_time_get_utc_minutes_native(ms: number): number;
  /** [internal-abi-bridge] Direct UTC second getter expanded by the emitter. */
  export function __ntsc_time_get_utc_seconds_native(ms: number): number;
  /** [internal-abi-bridge] Direct UTC millisecond getter expanded by the emitter. */
  export function __ntsc_time_get_utc_milliseconds_native(ms: number): number;
  /** [internal-abi-bridge] Direct UTC weekday getter expanded by the emitter. */
  export function __ntsc_time_get_utc_day_native(ms: number): number;
  /** [internal-abi-bridge] Direct local full-year getter expanded by the emitter. */
  export function __ntsc_time_get_full_year_native(ms: number): number;
  /** [internal-abi-bridge] Direct local month getter expanded by the emitter. */
  export function __ntsc_time_get_month_native(ms: number): number;
  /** [internal-abi-bridge] Direct local date getter expanded by the emitter. */
  export function __ntsc_time_get_date_native(ms: number): number;
  /** [internal-abi-bridge] Direct local hour getter expanded by the emitter. */
  export function __ntsc_time_get_hours_native(ms: number): number;
  /** [internal-abi-bridge] Direct local minute getter expanded by the emitter. */
  export function __ntsc_time_get_minutes_native(ms: number): number;
  /** [internal-abi-bridge] Direct local second getter expanded by the emitter. */
  export function __ntsc_time_get_seconds_native(ms: number): number;
  /** [internal-abi-bridge] Direct local millisecond getter expanded by the emitter. */
  export function __ntsc_time_get_milliseconds_native(ms: number): number;
  /** [internal-abi-bridge] Direct local weekday getter expanded by the emitter. */
  export function __ntsc_time_get_day_native(ms: number): number;
  /** [internal-abi-bridge] Direct time-part setter expanded by the emitter. */
  export function __ntsc_time_set_part_native(
    ms: number,
    part: number,
    value: number,
    utc: number,
  ): number;

  /** [stable-feature-api] Reserves a native timer id without arming it. */
  export function __ntsc_timer_reserve_native(delayMs: number, repeat: number): number;
  /** [stable-feature-api] Arms a previously reserved native timer. */
  export function __ntsc_timer_arm_native(id: number): boolean;
  /** [stable-feature-api] Cancels an active or ready native timer idempotently. */
  export function __ntsc_timer_cancel_native(id: number): boolean;
  /** [stable-feature-api] Refreshes an active native timer against its original delay. */
  export function __ntsc_timer_refresh_native(id: number): boolean;
  /** [stable-feature-api] Pops the next ready timer id, or 0 when none is ready. */
  export function __ntsc_timer_pop_ready_native(): number;
  /** [stable-feature-api] Blocks until a timer is ready or no timers remain active. */
  export function __ntsc_timer_wait_ready_or_empty_native(): number;
  /** [stable-feature-api] Returns active native timer count. */
  export function __ntsc_timer_active_count_native(): number;
  /** [stable-feature-api] Milliseconds of the timer clock, modulo 2^30: only the difference between two says something. */
  export function __ntsc_timer_clock_native(): number;
  /** [stable-feature-api] Shuts down the internal TimerThread for executable teardown. */
  export function __ntsc_timer_shutdown_native(): void;
}

declare module "native:json" {
  export const JSON: {
    stringify(
      value: unknown,
      replacer?: null | readonly (string | number)[] | ((key: string, value: unknown) => unknown),
      space?: number | string,
    ): string;
    parse(text: string, reviver?: (key: string, value: unknown) => unknown): unknown;
    parse<T>(text: string): T;
  };

  /**
   * Reads a text as JSON in the form of `T`, as `JSON.parse<T>` does, and throws when the text has another form, saying where:
   * `itens[3].preco: esperava número, veio texto`. The message never has a value of the text.
   *
   * It is how a function reads JSON for its caller: take it as the last parameter, optional. Where a call leaves it out, the compiler
   * puts the reader of that call's `T`. A function whose own `T` is open receives one and passes it on.
   *
   *     function load<T>(path: string, read?: JsonReader<T>): T { return jsonReader(read)(readFileSync(path, "utf8")); }
   *     const user = load<User>("user.json");
   */
  export interface JsonReader<T> { (text: string): T }

  /** The reader that was given, or the one of `T` where nothing was: `jsonReader<User>()`. Throws when the compiler had no call to put one in. */
  export function jsonReader<T>(read?: JsonReader<T>): JsonReader<T>;
}

declare module "native:date" {
  export class Date {
    constructor();
    constructor(value: number | string | Date);
    constructor(
      year: number,
      month: number,
      day?: number,
      hours?: number,
      minutes?: number,
      seconds?: number,
      milliseconds?: number,
    );

    static now(): number;
    static parse(text: string): number;
    static UTC(
      year: number,
      month?: number,
      day?: number,
      hours?: number,
      minutes?: number,
      seconds?: number,
      milliseconds?: number,
    ): number;

    getTime(): number;
    valueOf(): number;
    getTimezoneOffset(): number;
    getDay(): number;
    getUTCDay(): number;

    getUTCFullYear(): number;
    getUTCMonth(): number;
    getUTCDate(): number;
    getUTCHours(): number;
    getUTCMinutes(): number;
    getUTCSeconds(): number;
    getUTCMilliseconds(): number;

    getFullYear(): number;
    getMonth(): number;
    getDate(): number;
    getHours(): number;
    getMinutes(): number;
    getSeconds(): number;
    getMilliseconds(): number;

    setTime(ms: number): number;
    setUTCFullYear(value: number, month?: number, date?: number): number;
    setUTCMonth(value: number, date?: number): number;
    setUTCDate(value: number): number;
    setUTCHours(
      value: number,
      minutes?: number,
      seconds?: number,
      milliseconds?: number,
    ): number;
    setUTCMinutes(value: number, seconds?: number, milliseconds?: number): number;
    setUTCSeconds(value: number, milliseconds?: number): number;
    setUTCMilliseconds(value: number): number;
    setFullYear(value: number, month?: number, date?: number): number;
    setMonth(value: number, date?: number): number;
    setDate(value: number): number;
    setHours(
      value: number,
      minutes?: number,
      seconds?: number,
      milliseconds?: number,
    ): number;
    setMinutes(value: number, seconds?: number, milliseconds?: number): number;
    setSeconds(value: number, milliseconds?: number): number;
    setMilliseconds(value: number): number;

    toISOString(): string;
    toUTCString(): string;
    toString(): string;
    toDateString(): string;
    toTimeString(): string;
    /** Without a language, always as in `en-US`. The language and the options are written in the call: only what the program names goes with it. */
    toLocaleString(locale?: string, options?: Intl.DateTimeFormatOptions): string;
    toLocaleDateString(locale?: string, options?: Intl.DateTimeFormatOptions): string;
    toLocaleTimeString(locale?: string, options?: Intl.DateTimeFormatOptions): string;
    toJSON(): string | null;
  }
}
