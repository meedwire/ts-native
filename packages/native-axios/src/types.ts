import type { JsonReader } from "native:json";
import type { AxiosHeaders } from "./headers.ts";

/** `false` and `null` keep the header out of the request; `undefined` too, and lets another value come in. */
export type AxiosHeaderValue = string | string[] | number | boolean | null | undefined;
export type RawAxiosHeaders = Record<string, AxiosHeaderValue>;
export type RawAxiosRequestHeaders = RawAxiosHeaders;
export type AxiosRequestHeaders = AxiosHeaders;
export type AxiosResponseHeaders = AxiosHeaders;

export type Method =
  | "get" | "GET" | "delete" | "DELETE" | "head" | "HEAD" | "options" | "OPTIONS" | "post" | "POST" | "put" | "PUT" | "patch" | "PATCH" | "query" | "QUERY";
export type ResponseType = "json" | "text" | "arraybuffer" | "blob" | "formdata" | "stream";

export interface AxiosBasicCredentials {
  username: string;
  password: string;
}

export interface AxiosProgressEvent {
  loaded: number;
  /** Only when the server said how long the body is. */
  total?: number;
  /** From 0 to 1. */
  progress?: number;
  /** How many came since the last event. */
  bytes: number;
  download: true;
  lengthComputable: boolean;
}

export interface FormSerializerOptions {
  /** `a.b` in place of `a[b]`. */
  dots?: boolean;
  /** Of a list of values: `false` is `a[]`, `true` is `a[0]`, `null` is `a`. */
  indexes?: boolean | null;
  /** Whether a key that ends with `{}`, whose value goes as JSON, keeps the `{}`. */
  metaTokens?: boolean;
  /** How many levels an object may have (100). */
  maxDepth?: number;
}

export type CustomParamsSerializer = (params: object, options?: ParamsSerializerOptions) => string;

export interface ParamsSerializerOptions extends FormSerializerOptions {
  encode?: (value: string, defaultEncoder: (value: string) => string) => string;
  serialize?: CustomParamsSerializer;
}

export type AxiosRequestTransformer = (data: unknown, headers: AxiosHeaders, config: InternalAxiosRequestConfig) => unknown;
export type AxiosResponseTransformer = (data: unknown, headers: AxiosHeaders, status: number, config: InternalAxiosRequestConfig) => unknown;

/** What sends the request: `fetch`, or a function of a test. It gives the body as it came; the transforms of the response run after it. */
export type AxiosAdapter = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;

/** Every option but the headers, which the defaults keep apart by method. An option of axios that is not here does not exist: see the guide. */
export interface AxiosOptions {
  url?: string;
  method?: Method;
  baseURL?: string;
  /** `false`: the `baseURL` goes before an absolute `url` too. */
  allowAbsoluteUrls?: boolean;
  transformRequest?: AxiosRequestTransformer | AxiosRequestTransformer[];
  transformResponse?: AxiosResponseTransformer | AxiosResponseTransformer[];
  params?: object;
  paramsSerializer?: ParamsSerializerOptions | CustomParamsSerializer;
  data?: unknown;
  /** Milliseconds until the whole answer is here; 0 waits for ever. */
  timeout?: number;
  timeoutErrorMessage?: string;
  /** `true` uses the cookies of the program (`cookieStore`). */
  withCredentials?: boolean;
  adapter?: AxiosAdapter;
  auth?: AxiosBasicCredentials;
  responseType?: ResponseType;
  onDownloadProgress?: (event: AxiosProgressEvent) => void;
  /** `null`, or `undefined` written out, takes every status. */
  validateStatus?: ((status: number) => boolean) | null;
  /** 0 gives the redirect itself as the answer. Another number cannot be promised over the client of the system. */
  maxRedirects?: 0;
  signal?: AbortSignal;
  formSerializer?: FormSerializerOptions;
}

export interface AxiosRequestConfig extends AxiosOptions {
  headers?: RawAxiosHeaders | AxiosHeaders;
}

/** The config that the interceptors, the transforms and the answer have. */
export interface InternalAxiosRequestConfig extends AxiosOptions {
  method: Method;
  headers: AxiosHeaders;
}

/** The headers of every request (`common`), of the requests of a method, and, by their own names, of every request over those. */
export interface HeadersDefaults {
  common: RawAxiosHeaders;
  delete: RawAxiosHeaders;
  get: RawAxiosHeaders;
  head: RawAxiosHeaders;
  options: RawAxiosHeaders;
  patch: RawAxiosHeaders;
  post: RawAxiosHeaders;
  put: RawAxiosHeaders;
  query: RawAxiosHeaders;
  [name: string]: RawAxiosHeaders | AxiosHeaderValue;
}

export interface AxiosDefaults extends AxiosOptions {
  headers: HeadersDefaults;
}

export interface CreateAxiosDefaults extends AxiosOptions {
  headers?: AxiosHeaders | Record<string, RawAxiosHeaders | AxiosHeaderValue>;
}

/** What went over the network. */
export interface AxiosRequestInfo {
  method: string;
  url: string;
  /** Where the answer came from, after the redirects. */
  responseURL: string;
}

export interface AxiosResponse<T = unknown> {
  data: T;
  status: number;
  statusText: string;
  headers: AxiosHeaders;
  config: InternalAxiosRequestConfig;
  request?: AxiosRequestInfo;
}
export type AxiosPromise<T = unknown> = Promise<AxiosResponse<T>>;

export interface AxiosInterceptorOptions {
  /** With every interceptor of the request synchronous, the request leaves in the same turn. */
  synchronous?: boolean;
  runWhen?: ((config: InternalAxiosRequestConfig) => boolean) | null;
}

export interface AxiosInterceptorManager<V> {
  use(onFulfilled?: ((value: V) => V | Promise<V>) | null, onRejected?: ((error: unknown) => V | Promise<V>) | null, options?: AxiosInterceptorOptions): number;
  eject(id: number): void;
  clear(): void;
}

type With<R extends ResponseType> = AxiosRequestConfig & { responseType: R };

/** `get`, `delete`, `head` and `options`. `read` is put by the compiler: a generic function that calls with its own `T` receives one and passes it on. */
export interface AxiosCall {
  <T extends ArrayBuffer = ArrayBuffer>(url: string, config: With<"arraybuffer">): Promise<AxiosResponse<ArrayBuffer>>;
  <T extends Blob = Blob>(url: string, config: With<"blob">): Promise<AxiosResponse<Blob>>;
  <T extends string = string>(url: string, config: With<"text">): Promise<AxiosResponse<string>>;
  <T extends FormData = FormData>(url: string, config: With<"formdata">): Promise<AxiosResponse<FormData>>;
  <T extends ReadableStream<Uint8Array> = ReadableStream<Uint8Array>>(url: string, config: With<"stream">): Promise<AxiosResponse<ReadableStream<Uint8Array>>>;
  <T = unknown>(url: string, config?: AxiosRequestConfig, read?: JsonReader<T>): Promise<AxiosResponse<T>>;
}

/** `post`, `put`, `patch` and their `Form`. */
export interface AxiosBodyCall {
  <T extends ArrayBuffer = ArrayBuffer>(url: string, data: unknown, config: With<"arraybuffer">): Promise<AxiosResponse<ArrayBuffer>>;
  <T extends Blob = Blob>(url: string, data: unknown, config: With<"blob">): Promise<AxiosResponse<Blob>>;
  <T extends string = string>(url: string, data: unknown, config: With<"text">): Promise<AxiosResponse<string>>;
  <T extends FormData = FormData>(url: string, data: unknown, config: With<"formdata">): Promise<AxiosResponse<FormData>>;
  <T extends ReadableStream<Uint8Array> = ReadableStream<Uint8Array>>(url: string, data: unknown, config: With<"stream">): Promise<AxiosResponse<ReadableStream<Uint8Array>>>;
  <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig, read?: JsonReader<T>): Promise<AxiosResponse<T>>;
}

/** `request`, and the instance itself. */
export interface AxiosRequestCall {
  <T extends ArrayBuffer = ArrayBuffer>(config: With<"arraybuffer">): Promise<AxiosResponse<ArrayBuffer>>;
  <T extends Blob = Blob>(config: With<"blob">): Promise<AxiosResponse<Blob>>;
  <T extends string = string>(config: With<"text">): Promise<AxiosResponse<string>>;
  <T extends FormData = FormData>(config: With<"formdata">): Promise<AxiosResponse<FormData>>;
  <T extends ReadableStream<Uint8Array> = ReadableStream<Uint8Array>>(config: With<"stream">): Promise<AxiosResponse<ReadableStream<Uint8Array>>>;
  <T = unknown>(config: AxiosRequestConfig, read?: JsonReader<T>): Promise<AxiosResponse<T>>;
}

export interface AxiosInstance extends AxiosRequestCall, AxiosCall {
  readonly defaults: AxiosDefaults;
  readonly interceptors: { readonly request: AxiosInterceptorManager<InternalAxiosRequestConfig>; readonly response: AxiosInterceptorManager<AxiosResponse> };
  readonly request: AxiosRequestCall;
  readonly get: AxiosCall;
  readonly delete: AxiosCall;
  readonly head: AxiosCall;
  readonly options: AxiosCall;
  readonly post: AxiosBodyCall;
  readonly put: AxiosBodyCall;
  readonly patch: AxiosBodyCall;
  readonly query: AxiosBodyCall;
  readonly postForm: AxiosBodyCall;
  readonly putForm: AxiosBodyCall;
  readonly patchForm: AxiosBodyCall;
  getUri(config?: AxiosRequestConfig): string;
  create(config?: CreateAxiosDefaults): AxiosInstance;
}
