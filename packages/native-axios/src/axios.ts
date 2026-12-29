import type { JsonReader } from "native:json";
import "native:string";
import { fetchAdapter, statusError, takesStatus } from "./adapter.ts";
import { DEFAULTS, mergeDefaults, requestConfig } from "./config.ts";
import type { Call } from "./config.ts";
import { AxiosError, CanceledError } from "./error.ts";
import { AxiosHeaders } from "./headers.ts";
import { InterceptorManager, walk } from "./interceptors.ts";
import type { Step } from "./interceptors.ts";
import { conform, readText } from "./read.ts";
import { applyRequest, applyResponse, onlyReadsJson } from "./transform.ts";
import type {
  AxiosBodyCall, AxiosCall, AxiosDefaults, AxiosInstance, AxiosRequestConfig, AxiosResponse, CreateAxiosDefaults, InternalAxiosRequestConfig, Method,
} from "./types.ts";
import { fullURL } from "./url.ts";

type Read = JsonReader<unknown> | undefined;

function refuseCanceled(config: InternalAxiosRequestConfig): void {
  if (config.signal?.aborted === true) throw new CanceledError(null, config, undefined, config.signal.reason);
}

/**
 * Sends, and gives the answer with its body read. With nobody to come after (`last`) the body leaves in the form of the caller, and JSON is
 * read once, straight into it. Who comes after may change it, and then whoever ends the chain conforms it.
 */
async function dispatch(config: InternalAxiosRequestConfig, read: Read, last: boolean): Promise<AxiosResponse> {
  refuseCanceled(config);
  config.data = applyRequest(config);
  if (config.method === "post" || config.method === "put" || config.method === "patch") config.headers.setContentType("application/x-www-form-urlencoded", false);
  const adapter = config.adapter ?? fetchAdapter, kind = config.responseType;
  const straight = last && read !== undefined && (kind === undefined || kind === "json") && onlyReadsJson(config);
  let response: AxiosResponse;
  try {
    response = await adapter(config);
  } catch (error) {
    if (adapter !== fetchAdapter && error instanceof AxiosError && error.response !== undefined) {
      error.response.data = applyResponse(error.response.data, error.response.headers, error.response.status, config);
    }
    throw error;
  }
  refuseCanceled(config);
  // An adapter of the program says by itself which status is an error.
  const taken = adapter !== fetchAdapter || takesStatus(response), data = response.data;
  if (taken && straight && read !== undefined && typeof data === "string") {
    response.data = readText(data, response, read);
    return response;
  }
  response.data = applyResponse(data, response.headers, response.status, config);
  if (!taken) throw statusError(response);
  if (last) response.data = conform(response, read);
  return response;
}

type Handlers<V> = InterceptorManager<V>["handlers"];

class Client {
  readonly defaults: AxiosDefaults;
  readonly requests = new InterceptorManager<InternalAxiosRequestConfig>();
  readonly responses = new InterceptorManager<AxiosResponse>();

  constructor(defaults: AxiosDefaults) {
    this.defaults = defaults;
  }

  request(given: AxiosRequestConfig | undefined, call: Call, read: Read): Promise<AxiosResponse> {
    try {
      const config = requestConfig(this.defaults, given, call), before = this.requests.handlers, after = this.responses.handlers;
      return before.length === 0 && after.length === 0 ? dispatch(config, read, true) : this.chain(config, before, after, read);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  private async chain(config: InternalAxiosRequestConfig, all: Handlers<InternalAxiosRequestConfig>, after: Handlers<AxiosResponse>, read: Read): Promise<AxiosResponse> {
    const before = all.filter((one) => !one.runWhen || one.runWhen(config)).reverse();
    const ready = before.every((one) => one.synchronous) ? this.now(before, config) : await walk(before, { ok: true, value: config });
    if (after.length === 0) {
      if (!ready.ok) throw ready.error;
      return dispatch(ready.value, read, true);
    }
    let step: Step<AxiosResponse>;
    if (!ready.ok) step = ready;
    else {
      try {
        step = { ok: true, value: await dispatch(ready.value, read, false) };
      } catch (error) {
        step = { ok: false, error };
      }
    }
    const end = await walk(after, step);
    if (!end.ok) throw end.error;
    end.value.data = conform(end.value, read);
    return end.value;
  }

  /** The interceptors of a request when all are synchronous: the request leaves in the turn of the call, and the first error ends them. */
  private now(handlers: Handlers<InternalAxiosRequestConfig>, first: InternalAxiosRequestConfig): Step<InternalAxiosRequestConfig> {
    let config = first;
    for (const { fulfilled, rejected } of handlers) {
      try {
        const next = fulfilled ? fulfilled(config) : config;
        if (next instanceof Promise) return { ok: false, error: new AxiosError("An interceptor said to be synchronous gave a promise", AxiosError.ERR_BAD_OPTION, config) };
        config = next;
      } catch (error) {
        if (!rejected) return { ok: false, error };
        try {
          rejected(error);
        } catch (again) {
          return { ok: false, error: again };
        }
        return { ok: true, value: config };
      }
    }
    return { ok: true, value: config };
  }
}

function withoutBody(client: Client, method: Method): AxiosCall {
  function send<T extends ArrayBuffer = ArrayBuffer>(url: string, config: AxiosRequestConfig & { responseType: "arraybuffer" }): Promise<AxiosResponse<ArrayBuffer>>;
  function send<T extends Blob = Blob>(url: string, config: AxiosRequestConfig & { responseType: "blob" }): Promise<AxiosResponse<Blob>>;
  function send<T extends string = string>(url: string, config: AxiosRequestConfig & { responseType: "text" }): Promise<AxiosResponse<string>>;
  function send<T extends FormData = FormData>(url: string, config: AxiosRequestConfig & { responseType: "formdata" }): Promise<AxiosResponse<FormData>>;
  function send<T extends ReadableStream<Uint8Array> = ReadableStream<Uint8Array>>(url: string, config: AxiosRequestConfig & { responseType: "stream" }): Promise<AxiosResponse<ReadableStream<Uint8Array>>>;
  function send<T = unknown>(url: string, config?: AxiosRequestConfig, read?: JsonReader<T>): Promise<AxiosResponse<T>>;
  function send(url: string, config?: AxiosRequestConfig, read?: JsonReader<unknown>): Promise<AxiosResponse> {
    return client.request(config, { url, method, data: config?.data }, read);
  }
  return send;
}

function withBody(client: Client, method: Method, isForm: boolean): AxiosBodyCall {
  function send<T extends ArrayBuffer = ArrayBuffer>(url: string, data: unknown, config: AxiosRequestConfig & { responseType: "arraybuffer" }): Promise<AxiosResponse<ArrayBuffer>>;
  function send<T extends Blob = Blob>(url: string, data: unknown, config: AxiosRequestConfig & { responseType: "blob" }): Promise<AxiosResponse<Blob>>;
  function send<T extends string = string>(url: string, data: unknown, config: AxiosRequestConfig & { responseType: "text" }): Promise<AxiosResponse<string>>;
  function send<T extends FormData = FormData>(url: string, data: unknown, config: AxiosRequestConfig & { responseType: "formdata" }): Promise<AxiosResponse<FormData>>;
  function send<T extends ReadableStream<Uint8Array> = ReadableStream<Uint8Array>>(url: string, data: unknown, config: AxiosRequestConfig & { responseType: "stream" }): Promise<AxiosResponse<ReadableStream<Uint8Array>>>;
  function send<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig, read?: JsonReader<T>): Promise<AxiosResponse<T>>;
  function send(url: string, data?: unknown, config?: AxiosRequestConfig, read?: JsonReader<unknown>): Promise<AxiosResponse> {
    return client.request(isForm ? asForm(config) : config, { url, method, data }, read);
  }
  return send;
}

function asForm(config: AxiosRequestConfig | undefined): AxiosRequestConfig {
  return { ...config, headers: AxiosHeaders.concat(config?.headers).setContentType("multipart/form-data", true) };
}

export function createInstance(defaults: AxiosDefaults): AxiosInstance {
  const client = new Client(defaults), get = withoutBody(client, "get");
  function request<T extends ArrayBuffer = ArrayBuffer>(config: AxiosRequestConfig & { responseType: "arraybuffer" }): Promise<AxiosResponse<ArrayBuffer>>;
  function request<T extends Blob = Blob>(config: AxiosRequestConfig & { responseType: "blob" }): Promise<AxiosResponse<Blob>>;
  function request<T extends string = string>(config: AxiosRequestConfig & { responseType: "text" }): Promise<AxiosResponse<string>>;
  function request<T extends FormData = FormData>(config: AxiosRequestConfig & { responseType: "formdata" }): Promise<AxiosResponse<FormData>>;
  function request<T extends ReadableStream<Uint8Array> = ReadableStream<Uint8Array>>(config: AxiosRequestConfig & { responseType: "stream" }): Promise<AxiosResponse<ReadableStream<Uint8Array>>>;
  function request<T = unknown>(config: AxiosRequestConfig, read?: JsonReader<T>): Promise<AxiosResponse<T>>;
  function request<T extends ArrayBuffer = ArrayBuffer>(url: string, config: AxiosRequestConfig & { responseType: "arraybuffer" }): Promise<AxiosResponse<ArrayBuffer>>;
  function request<T extends Blob = Blob>(url: string, config: AxiosRequestConfig & { responseType: "blob" }): Promise<AxiosResponse<Blob>>;
  function request<T extends string = string>(url: string, config: AxiosRequestConfig & { responseType: "text" }): Promise<AxiosResponse<string>>;
  function request<T extends FormData = FormData>(url: string, config: AxiosRequestConfig & { responseType: "formdata" }): Promise<AxiosResponse<FormData>>;
  function request<T extends ReadableStream<Uint8Array> = ReadableStream<Uint8Array>>(url: string, config: AxiosRequestConfig & { responseType: "stream" }): Promise<AxiosResponse<ReadableStream<Uint8Array>>>;
  function request<T = unknown>(url: string, config?: AxiosRequestConfig, read?: JsonReader<T>): Promise<AxiosResponse<T>>;
  function request(first: string | AxiosRequestConfig, second?: AxiosRequestConfig | JsonReader<unknown>, third?: JsonReader<unknown>): Promise<AxiosResponse> {
    const read = typeof second === "function" ? second : third, given = typeof first !== "string" ? first : typeof second === "function" ? undefined : second;
    return client.request(given, { url: typeof first === "string" ? first : first.url, method: given?.method, data: given?.data }, read);
  }
  return Object.assign(request, {
    defaults,
    interceptors: { request: client.requests, response: client.responses },
    request, get,
    delete: withoutBody(client, "delete"), head: withoutBody(client, "head"), options: withoutBody(client, "options"),
    post: withBody(client, "post", false), put: withBody(client, "put", false), patch: withBody(client, "patch", false), query: withBody(client, "query", false),
    postForm: withBody(client, "post", true), putForm: withBody(client, "put", true), patchForm: withBody(client, "patch", true),
    getUri: (config?: AxiosRequestConfig): string => fullURL(requestConfig(defaults, config, { url: config?.url, method: config?.method, data: undefined })),
    create: (config?: CreateAxiosDefaults): AxiosInstance => createInstance(mergeDefaults(defaults, config ?? {})),
  });
}

export const axios: AxiosInstance = createInstance(mergeDefaults(DEFAULTS, {}));
