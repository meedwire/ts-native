/** The headers of a request or of an answer: a name is the same in any case, and keeps the case it was first written in. */
import "native:string";
import { AxiosError } from "./error.ts";
import type { AxiosHeaderValue, RawAxiosHeaders } from "./types.ts";

export type AxiosHeaderMatcher = string | RegExp | ((value: AxiosHeaderValue, name: string) => boolean);

/** Letters, digits and ``-_^`|~,!#$%&'*+.``: what a name may have. */
function isName(name: string): boolean {
  const end = name.length;
  for (let i = 0; i < end; i++) {
    const code = name.charCodeAt(i);
    const taken = (code >= 94 && code <= 122) || (code >= 65 && code <= 90) || (code >= 42 && code <= 46) || (code >= 48 && code <= 57) || (code >= 35 && code <= 39) || code === 33 || code === 124 || code === 126;
    if (!taken) return false;
  }
  return true;
}

/** A value with a line break or a control character is refused: it would write another header. */
function cleanValue(name: string, value: AxiosHeaderValue): AxiosHeaderValue {
  if (value === undefined || value === null || value === false) return value;
  if (Array.isArray(value)) return value.map((one) => cleanText(name, one));
  return cleanText(name, String(value));
}

/** The last value found clean: the `Accept` of an instance goes in all its requests. */
let clean = "";

function cleanText(name: string, value: string): string {
  if (value === clean) return value;
  const text = value.trim(), end = text.length;
  for (let i = 0; i < end; i++) {
    const code = text.charCodeAt(i);
    if ((code < 32 && code !== 9) || code === 127) throw new AxiosError(`Invalid character in the header ${name}`, AxiosError.ERR_BAD_OPTION_VALUE);
  }
  clean = text;
  return text;
}

function matches(matcher: AxiosHeaderMatcher | undefined, value: AxiosHeaderValue, name: string, subject: AxiosHeaderValue): boolean {
  if (matcher === undefined) return true;
  if (typeof matcher === "function") return matcher(value, name);
  if (typeof subject !== "string") return false;
  return typeof matcher === "string" ? subject.includes(matcher) : matcher.test(subject);
}

interface Entry {
  /** The name in lower case. */
  readonly key: string;
  name: string;
  value: AxiosHeaderValue;
}

export class AxiosHeaders {
  /** In the order they came. A request has a few, and looking through them costs less than a map. */
  private known: Entry[] = [];
  /** The headers of an answer until someone looks at them: most programs never do. */
  private answer: Headers | null = null;

  /** An object, other headers, or the text of a block of headers. */
  constructor(headers?: RawAxiosHeaders | AxiosHeaders | string) {
    if (headers !== undefined) this.set(headers);
  }

  static ofAnswer(answer: Headers): AxiosHeaders {
    const out = new AxiosHeaders();
    out.answer = answer;
    return out;
  }

  private get entries(): Entry[] {
    const answer = this.answer;
    if (answer !== null) {
      this.answer = null;
      answer.forEach((value, name) => this.add(name, value));
    }
    return this.known;
  }

  /** `rewrite`: `true` always writes, `false` only what is not there. Without it, everything but a header that is `false`. */
  set(headers: RawAxiosHeaders | AxiosHeaders | string, rewrite?: boolean): this;
  set(name: string, value: AxiosHeaderValue, rewrite?: boolean): this;
  set(first: RawAxiosHeaders | AxiosHeaders | string, second?: AxiosHeaderValue, third?: boolean): this {
    const rewrite = typeof second === "boolean" ? second : undefined;
    if (first instanceof AxiosHeaders) {
      for (const { key, name, value } of first.entries) this.put(key, name, Array.isArray(value) ? value.slice() : value, rewrite);
    } else if (typeof first !== "string") {
      for (const [name, value] of Object.entries(first)) this.write(name, value, rewrite);
    } else if (first.includes(":") || first.includes("\n")) {
      if (second !== undefined && typeof second !== "boolean") throw new AxiosError("Invalid header name", AxiosError.ERR_BAD_OPTION_VALUE);
      for (const line of first.split("\n")) {
        const colon = line.indexOf(":");
        if (colon > 0) this.add(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
      }
    } else this.write(first, second, third);
    return this;
  }

  private write(given: string, value: AxiosHeaderValue, rewrite: boolean | undefined): void {
    const name = given.trim();
    if (name === "") return;
    if (!isName(name)) throw new AxiosError("Invalid header name", AxiosError.ERR_BAD_OPTION_VALUE);
    this.put(name.toLowerCase(), name, cleanValue(name, value), rewrite);
  }

  private put(key: string, name: string, value: AxiosHeaderValue, rewrite: boolean | undefined): void {
    const old = this.find(key);
    if (old === undefined) this.entries.push({ key, name, value });
    else if (old.value === undefined || rewrite === true || (rewrite === undefined && old.value !== false)) old.value = value;
  }

  private find(key: string): Entry | undefined {
    for (const entry of this.entries) if (entry.key === key) return entry;
    return undefined;
  }

  /** Whether any went away. */
  private keep(stays: (entry: Entry) => boolean): boolean {
    const before = this.entries.length;
    this.known = this.entries.filter(stays);
    return this.entries.length < before;
  }

  /** One line of an answer: the same name again joins the first, and `set-cookie` is always a list. */
  add(name: string, value: string): void {
    const key = name.toLowerCase(), old = this.find(key);
    if (key === "set-cookie") {
      if (old !== undefined && Array.isArray(old.value)) old.value.push(value);
      else this.entries.push({ key, name, value: [value] });
    } else if (old === undefined) this.entries.push({ key, name, value });
    else old.value = `${String(old.value)}, ${value}`;
  }

  get(name: string): AxiosHeaderValue;
  get(name: string, parser: RegExp): RegExpExecArray | null;
  get(name: string, parser?: RegExp): AxiosHeaderValue | RegExpExecArray {
    const value = this.find(name.trim().toLowerCase())?.value;
    if (parser === undefined) return value;
    return typeof value === "string" ? parser.exec(value) : null;
  }

  has(name: string, matcher?: AxiosHeaderMatcher): boolean {
    const entry = this.find(name.trim().toLowerCase());
    return entry !== undefined && entry.value !== undefined && matches(matcher, entry.value, entry.name, entry.value);
  }

  delete(name: string | string[], matcher?: AxiosHeaderMatcher): boolean {
    const keys = (Array.isArray(name) ? name : [name]).map((one) => one.trim().toLowerCase());
    return this.keep((entry) => !keys.includes(entry.key) || !matches(matcher, entry.value, entry.name, entry.value));
  }

  /** All of them, or the ones whose name matches. */
  clear(matcher?: AxiosHeaderMatcher): boolean {
    return this.keep((entry) => !matches(matcher, entry.value, entry.name, entry.name));
  }

  /** `true` writes every name as `Content-Type` is written. */
  normalize(format: boolean): this {
    if (format) for (const entry of this.entries) entry.name = entry.key.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("-");
    return this;
  }

  concat(...targets: (RawAxiosHeaders | AxiosHeaders | string | null | undefined)[]): AxiosHeaders {
    return AxiosHeaders.concat(this, ...targets);
  }

  /** The ones that are sent. `true` joins a list with commas. */
  toJSON(asStrings = false): Record<string, string | string[]> {
    const out: [string, string | string[]][] = [];
    for (const { name, value } of this.entries) {
      if (value === undefined || value === null || value === false) continue;
      out.push([name, Array.isArray(value) ? (asStrings ? value.join(", ") : value) : String(value)]);
    }
    return Object.fromEntries(out);
  }

  /** Every header with its value as it was set, `false` and `undefined` too. */
  toRaw(): RawAxiosHeaders {
    return Object.fromEntries(this.entries.map(({ name, value }): [string, AxiosHeaderValue] => [name, value]));
  }

  /** What `fetch` takes. */
  toLines(): string[][] {
    const out: string[][] = [];
    for (const { name, value } of this.entries) if (value !== undefined && value !== null && value !== false) out.push([name, Array.isArray(value) ? value.join(", ") : String(value)]);
    return out;
  }

  toString(): string {
    return Object.entries(this.toJSON()).map(([name, value]) => `${name}: ${Array.isArray(value) ? value.join(",") : value}`).join("\n");
  }

  getSetCookie(): string[] {
    const value = this.get("set-cookie");
    return Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  }

  static from(headers?: RawAxiosHeaders | AxiosHeaders | string): AxiosHeaders {
    return headers instanceof AxiosHeaders ? headers : new AxiosHeaders(headers);
  }

  static concat(first: RawAxiosHeaders | AxiosHeaders | string | null | undefined, ...targets: (RawAxiosHeaders | AxiosHeaders | string | null | undefined)[]): AxiosHeaders {
    const out = new AxiosHeaders();
    for (const one of [first, ...targets]) if (one !== undefined && one !== null) out.set(one);
    return out;
  }

  // The names that a program writes with a dot or in brackets. Another name goes through `get` and `set`: it is a compile error here, and not a value lost.
  get Accept(): AxiosHeaderValue { return this.get("accept"); }
  set Accept(value: AxiosHeaderValue) { this.write("Accept", value, true); }
  get Authorization(): AxiosHeaderValue { return this.get("authorization"); }
  set Authorization(value: AxiosHeaderValue) { this.write("Authorization", value, true); }
  get authorization(): AxiosHeaderValue { return this.get("authorization"); }
  set authorization(value: AxiosHeaderValue) { this.write("Authorization", value, true); }
  get "Content-Type"(): AxiosHeaderValue { return this.get("content-type"); }
  set "Content-Type"(value: AxiosHeaderValue) { this.write("Content-Type", value, true); }
  get "content-type"(): AxiosHeaderValue { return this.get("content-type"); }
  set "content-type"(value: AxiosHeaderValue) { this.write("Content-Type", value, true); }
  get "content-length"(): AxiosHeaderValue { return this.get("content-length"); }
  get "content-disposition"(): AxiosHeaderValue { return this.get("content-disposition"); }
  get "set-cookie"(): string[] { return this.getSetCookie(); }
  get etag(): AxiosHeaderValue { return this.get("etag"); }
  get location(): AxiosHeaderValue { return this.get("location"); }

  setAccept(value: AxiosHeaderValue, rewrite?: boolean): this { return this.set("Accept", value, rewrite); }
  getAccept(): AxiosHeaderValue { return this.get("accept"); }
  hasAccept(matcher?: AxiosHeaderMatcher): boolean { return this.has("accept", matcher); }
  setAuthorization(value: AxiosHeaderValue, rewrite?: boolean): this { return this.set("Authorization", value, rewrite); }
  getAuthorization(): AxiosHeaderValue { return this.get("authorization"); }
  hasAuthorization(matcher?: AxiosHeaderMatcher): boolean { return this.has("authorization", matcher); }
  setContentType(value: AxiosHeaderValue, rewrite?: boolean): this { return this.set("Content-Type", value, rewrite); }
  getContentType(): AxiosHeaderValue { return this.get("content-type"); }
  hasContentType(matcher?: AxiosHeaderMatcher): boolean { return this.has("content-type", matcher); }
  setUserAgent(value: AxiosHeaderValue, rewrite?: boolean): this { return this.set("User-Agent", value, rewrite); }
  getUserAgent(): AxiosHeaderValue { return this.get("user-agent"); }
  hasUserAgent(matcher?: AxiosHeaderMatcher): boolean { return this.has("user-agent", matcher); }
}
