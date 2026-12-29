import { Date } from "native:date";
import "native:string";
import { AxiosHeaders } from "./headers.ts";
import { transformRequest, transformResponse } from "./transform.ts";
import type {
  AxiosDefaults, AxiosHeaderValue, AxiosOptions, AxiosRequestConfig, CreateAxiosDefaults, HeadersDefaults, InternalAxiosRequestConfig, Method, RawAxiosHeaders,
} from "./types.ts";

/** Whether two values are objects whose fields join, and not a list or something with a class of its own. */
function joins(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof URLSearchParams) && !(value instanceof Date);
}

function joined(first: object, second: object): object {
  const out: [string, unknown][] = Object.entries(first);
  for (const [key, value] of Object.entries(second)) {
    const old = out.find((one) => one[0] === key);
    if (old === undefined) out.push([key, value]);
    else old[1] = joins(old[1]) && joins(value) ? joined(old[1], value) : value;
  }
  return Object.fromEntries(out);
}

function joinOptional<V extends object>(first: V | undefined, second: V | undefined): V | undefined {
  return first === undefined ? second : second === undefined ? first : { ...first, ...second };
}

/** What a call says for itself, and never takes from the defaults. */
export interface Call {
  url: string | undefined;
  method: Method | undefined;
  data: unknown;
}

/**
 * The options of `second` over the ones of `first`, in one object. Every request makes one, from the defaults of its instance, which came from here too:
 * written with all its fields, each is found at once.
 */
function overlay<M extends Method | undefined, H>(first: AxiosOptions, second: AxiosOptions, call: Call, method: M, headers: H): AxiosOptions & { method: M; headers: H } {
  return {
    url: call.url, method, data: call.data, headers,
    baseURL: second.baseURL ?? first.baseURL,
    allowAbsoluteUrls: second.allowAbsoluteUrls ?? first.allowAbsoluteUrls,
    transformRequest: second.transformRequest ?? first.transformRequest,
    transformResponse: second.transformResponse ?? first.transformResponse,
    params: joins(first.params) && joins(second.params) ? joined(first.params, second.params) : second.params ?? first.params,
    paramsSerializer: second.paramsSerializer ?? first.paramsSerializer,
    timeout: second.timeout ?? first.timeout,
    timeoutErrorMessage: second.timeoutErrorMessage ?? first.timeoutErrorMessage,
    withCredentials: second.withCredentials ?? first.withCredentials,
    adapter: second.adapter ?? first.adapter,
    auth: second.auth ?? first.auth,
    responseType: second.responseType ?? first.responseType,
    onDownloadProgress: second.onDownloadProgress ?? first.onDownloadProgress,
    maxRedirects: second.maxRedirects ?? first.maxRedirects,
    signal: second.signal ?? first.signal,
    formSerializer: joinOptional(first.formSerializer, second.formSerializer),
    // Written out as `undefined` it takes every status, so what counts is that it is there.
    validateStatus: "validateStatus" in second ? second.validateStatus : first.validateStatus,
  };
}

export function mergeConfig(first: AxiosRequestConfig, second: AxiosRequestConfig): AxiosRequestConfig {
  const headers = new AxiosHeaders(first.headers);
  if (second.headers !== undefined) headers.set(second.headers, true);
  const out: AxiosRequestConfig = overlay(first, second, { url: second.url, method: undefined, data: second.data }, second.method, headers.toRaw());
  if (!("validateStatus" in first) && !("validateStatus" in second)) delete out.validateStatus;
  return out;
}

const isGroup = (value: RawAxiosHeaders | AxiosHeaderValue): value is RawAxiosHeaders => typeof value === "object" && value !== null && !Array.isArray(value);

/** The defaults of a new instance: the ones of the instance it comes from, and what `create` was given. */
export function mergeDefaults(first: AxiosDefaults, second: CreateAxiosDefaults): AxiosDefaults {
  const groups: { name: string; headers: AxiosHeaders }[] = [], own = new AxiosHeaders();
  const of = (name: string): AxiosHeaders => {
    const there = groups.find((one) => one.name === name);
    if (there !== undefined) return there.headers;
    const headers = new AxiosHeaders();
    groups.push({ name, headers });
    return headers;
  };
  for (const source of [first.headers, second.headers === undefined ? {} : second.headers instanceof AxiosHeaders ? second.headers.toRaw() : second.headers]) {
    for (const [name, value] of Object.entries(source)) {
      if (isGroup(value)) of(name).set(value, true);
      else own.set(name, value, true);
    }
  }
  const headers: HeadersDefaults = {
    common: of("common").toRaw(), delete: of("delete").toRaw(), get: of("get").toRaw(), head: of("head").toRaw(), options: of("options").toRaw(),
    patch: of("patch").toRaw(), post: of("post").toRaw(), put: of("put").toRaw(), query: of("query").toRaw(),
    ...own.toRaw(),
  };
  const call: Call = { url: second.url ?? first.url, method: undefined, data: second.data ?? first.data };
  return overlay(first, second, call, second.method ?? first.method, headers);
}

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "query"] as const;

const NO_CONFIG: AxiosRequestConfig = {};
/** `common` and one for each method: any other name in the headers of an instance is a header. */
const GROUPS = METHODS.length + 1;

/** What a request goes with: the headers of all, then of its method, then the ones of the instance by name, then its own. */
export function requestConfig(defaults: AxiosDefaults, given: AxiosRequestConfig | undefined, call: Call): InternalAxiosRequestConfig {
  const asked = (call.method ?? defaults.method ?? "get").toLowerCase(), method = METHODS.find((one) => one === asked) ?? "get";
  const config = given ?? NO_CONFIG, headers = new AxiosHeaders(defaults.headers.common).set(defaults.headers[method], true);
  if (Object.keys(defaults.headers).length > GROUPS) {
    const own = new AxiosHeaders();
    for (const [name, value] of Object.entries(defaults.headers)) if (!isGroup(value)) own.set(name, value, true);
    if (config.headers !== undefined) own.set(config.headers, true);
    headers.set(own);
  } else if (config.headers !== undefined) headers.set(config.headers instanceof AxiosHeaders ? config.headers : new AxiosHeaders().set(config.headers, true));
  return overlay(defaults, config, call, method, headers);
}

export const DEFAULTS: AxiosDefaults = {
  transformRequest: [transformRequest],
  transformResponse: [transformResponse],
  timeout: 0,
  validateStatus: (status: number): boolean => status >= 200 && status < 300,
  headers: { common: { Accept: "application/json, text/plain, */*" }, delete: {}, get: {}, head: {}, options: {}, patch: {}, post: {}, put: {}, query: {} },
};
