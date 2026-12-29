/** One request over `fetch`. */
import { performance } from "native:performance";
import "native:string";
import { clearTimeout, setTimeout } from "native:timers";
import { firstOf, hostAt } from "./address.ts";
import { AxiosError, CanceledError } from "./error.ts";
import { AxiosHeaders } from "./headers.ts";
import type { AxiosAdapter, AxiosBasicCredentials, AxiosProgressEvent, AxiosRequestInfo, AxiosResponse, InternalAxiosRequestConfig, ResponseType } from "./types.ts";
import { fullURL } from "./url.ts";

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The UTF-8 of a text; half of a surrogate pair goes as U+FFFD, as in `TextEncoder`. */
function utf8(text: string): number[] {
  const out: number[] = [];
  for (let at = 0; at < text.length; at++) {
    let code = text.charCodeAt(at);
    if (code >= 0xd800 && code <= 0xdfff) {
      const low = code < 0xdc00 && at + 1 < text.length ? text.charCodeAt(at + 1) : 0;
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        at++;
      } else code = 0xfffd;
    }
    if (code < 0x80) {
      out.push(code);
      continue;
    }
    if (code < 0x800) out.push(0xc0 | (code >> 6));
    else {
      if (code < 0x10000) out.push(0xe0 | (code >> 12));
      else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63));
      out.push(0x80 | ((code >> 6) & 63));
    }
    out.push(0x80 | (code & 63));
  }
  return out;
}

/** Written here because `native:buffer` or `TextEncoder` would come to the program for this alone. */
export function base64(text: string): string {
  const bytes = utf8(text), at = (index: number): number => bytes[index] ?? 0;
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const three = at(i) * 65536 + at(i + 1) * 256 + at(i + 2);
    for (let digit = 0; digit < 4; digit++) out += digit > bytes.length - i ? "=" : DIGITS.charAt((three >> (18 - digit * 6)) & 63);
  }
  return out;
}

/** `fetch` refuses an address with a name and a password: they go as `auth`. */
function apart(url: string): { url: string; auth?: AxiosBasicCredentials } {
  const start = url.includes("@") ? hostAt(url) : -1;
  if (start < 0 || !url.slice(start, firstOf(url, "/?#", start)).includes("@")) return { url };
  const whole = new URL(url);
  return { url: `${whole.protocol}//${whole.host}${whole.pathname}${whole.search}`, auth: { username: decoded(whole.username), password: decoded(whole.password) } };
}

/** What ends a request before its answer when it has a time: the time, or the caller. */
class Limit {
  private readonly controller = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;
  private readonly outer: AbortSignal | undefined;
  private readonly forward = (): void => this.controller.abort(this.outer?.reason);
  readonly signal = this.controller.signal;
  timedOut = false;

  constructor(outer: AbortSignal | undefined, timeout: number) {
    this.outer = outer;
    outer?.addEventListener("abort", this.forward, { once: true });
    this.timer = setTimeout(() => {
      this.timedOut = true;
      this.controller.abort();
    }, timeout);
  }

  /** The answer began: a stream that is still to be read keeps only the signal of the caller. */
  close(stillReading: boolean): void {
    clearTimeout(this.timer);
    if (!stillReading) this.outer?.removeEventListener("abort", this.forward);
  }
}

const EVENT_EVERY = 333;

/** The body in one piece, telling how much came: three times a second at most, and at the end. */
async function readTelling(response: Response, tell: (event: AxiosProgressEvent) => void): Promise<ArrayBuffer> {
  const length = Number(response.headers.get("content-length") ?? "NaN"), total = Number.isFinite(length) ? length : undefined;
  const parts: Uint8Array[] = [];
  let read = 0, told = 0, last = 0;
  const event = (): void => {
    const loaded = total === undefined ? read : Math.min(read, total);
    tell({ loaded, total, progress: total === undefined || total === 0 ? undefined : loaded / total, bytes: loaded - told, download: true, lengthComputable: total !== undefined });
    told = loaded;
    last = performance.now();
  };
  if (response.body !== null) {
    for await (const part of response.body) {
      parts.push(part);
      read += part.byteLength;
      if (last === 0 || performance.now() - last >= EVENT_EVERY) event();
    }
  }
  if (last === 0 || told < read) event();
  const out = new Uint8Array(read);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out.buffer;
}

async function readBody(response: Response, config: InternalAxiosRequestConfig): Promise<unknown> {
  const kind: ResponseType = config.responseType ?? "json", tell = config.onDownloadProgress;
  if (kind === "stream") {
    if (tell !== undefined) throw new AxiosError("onDownloadProgress does not go with a stream: count what is read from it", AxiosError.ERR_NOT_SUPPORT, config);
    return response.body ?? new Response("").body;
  }
  const from = tell === undefined ? response : new Response(await readTelling(response, tell), { headers: response.headers });
  if (kind === "arraybuffer") return from.arrayBuffer();
  if (kind === "blob") return from.blob();
  if (kind === "formdata") return from.formData();
  return from.text();
}

function bodyOf(data: unknown, config: InternalAxiosRequestConfig): BodyInit | undefined {
  if (data === undefined || data === null) return undefined;
  if (config.method === "get" || config.method === "head") throw new AxiosError(`A ${config.method} has no body: send it in params, or with another method`, AxiosError.ERR_BAD_REQUEST, config);
  if (typeof data === "string" || data instanceof FormData || data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data) || data instanceof URLSearchParams) return data;
  if (typeof data === "number" || typeof data === "boolean") return String(data);
  if (data instanceof ReadableStream) return data;
  throw new AxiosError("The body, after transformRequest, is not something to send", AxiosError.ERR_BAD_REQUEST, config);
}

export const fetchAdapter: AxiosAdapter = async (config) => {
  const target = apart(fullURL(config)), auth = config.auth ?? target.auth, headers = config.headers;
  if (auth !== undefined) headers.set("Authorization", `Basic ${base64(`${auth.username}:${auth.password}`)}`, true);
  // The boundary of a form is of whoever writes it.
  if (config.data instanceof FormData) headers.delete("content-type", (value) => !String(value).includes("boundary="));
  const request: AxiosRequestInfo = { method: config.method.toUpperCase(), url: target.url, responseURL: "" };
  const timeout = config.timeout ?? 0, limit = timeout > 0 ? new Limit(config.signal, timeout) : null;
  let streams = false;
  try {
    const response = await fetch(target.url, {
      method: request.method, headers: headers.toLines(), body: bodyOf(config.data, config), signal: limit === null ? config.signal : limit.signal, duplex: "half",
      credentials: config.withCredentials === true ? "include" : "omit", redirect: config.maxRedirects === 0 ? "manual" : "follow",
    });
    request.responseURL = response.url;
    const plain = config.onDownloadProgress === undefined && (config.responseType === undefined || config.responseType === "json" || config.responseType === "text");
    const data = plain ? await response.text() : await readBody(response, config);
    streams = config.responseType === "stream";
    return { data, status: response.status, statusText: response.statusText, headers: AxiosHeaders.ofAnswer(response.headers), config, request };
  } catch (error) {
    if (limit !== null && limit.timedOut) throw new AxiosError(config.timeoutErrorMessage ?? `timeout of ${timeout}ms exceeded`, AxiosError.ETIMEDOUT, config, request, undefined, error);
    if (config.signal?.aborted === true) throw new CanceledError(null, config, request, config.signal.reason);
    if (error instanceof AxiosError) throw error;
    if (error instanceof TypeError && error.message.includes("fetch")) throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config, request, undefined, error);
    throw new AxiosError(error instanceof Error ? error.message : String(error), AxiosError.ERR_BAD_REQUEST, config, request, undefined, error);
  } finally {
    limit?.close(streams);
  }
};

export function takesStatus({ config, status }: AxiosResponse): boolean {
  const takes = config.validateStatus;
  return status === 0 || takes === undefined || takes === null || takes(status);
}

export function statusError(response: AxiosResponse): AxiosError {
  const { config, status } = response, code = status >= 400 && status < 500 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE;
  return new AxiosError(`Request failed with status code ${status}`, code, config, response.request, response);
}
