import { jsonReader, JSON } from "native:json";
import type { JsonReader } from "native:json";
import { withoutSecrets } from "./address.ts";
import type { AxiosRequestInfo, AxiosResponse, InternalAxiosRequestConfig } from "./types.ts";

/** What an error says of itself in a log: nothing of the headers, of the body, of `auth`, or of what comes after the `?` of the address. */
export interface AxiosErrorReport {
  message: string;
  name: string;
  code?: string;
  status?: number;
  stack?: string;
  config?: { url?: string; method: string; baseURL?: string; timeout?: number };
}

export class AxiosError<T = unknown> extends Error {
  static readonly ERR_BAD_OPTION_VALUE = "ERR_BAD_OPTION_VALUE";
  static readonly ERR_BAD_OPTION = "ERR_BAD_OPTION";
  static readonly ECONNABORTED = "ECONNABORTED";
  static readonly ETIMEDOUT = "ETIMEDOUT";
  static readonly ERR_NETWORK = "ERR_NETWORK";
  static readonly ERR_BAD_RESPONSE = "ERR_BAD_RESPONSE";
  static readonly ERR_BAD_REQUEST = "ERR_BAD_REQUEST";
  static readonly ERR_CANCELED = "ERR_CANCELED";
  static readonly ERR_NOT_SUPPORT = "ERR_NOT_SUPPORT";
  static readonly ERR_INVALID_URL = "ERR_INVALID_URL";
  static readonly ERR_FORM_DATA_DEPTH_EXCEEDED = "ERR_FORM_DATA_DEPTH_EXCEEDED";

  readonly isAxiosError = true;
  code?: string;
  config?: InternalAxiosRequestConfig;
  request?: AxiosRequestInfo;
  response?: AxiosResponse<T>;
  status?: number;
  override cause?: unknown;

  constructor(message?: string, code?: string, config?: InternalAxiosRequestConfig, request?: AxiosRequestInfo, response?: AxiosResponse<T>, cause?: unknown) {
    super(message);
    this.name = "AxiosError";
    this.code = code;
    this.config = config;
    this.request = request;
    this.response = response;
    this.status = response?.status;
    this.cause = cause;
  }

  toJSON(): AxiosErrorReport {
    const config = this.config;
    return {
      message: this.message, name: this.name, code: this.code, status: this.status, stack: this.stack,
      config: config === undefined ? undefined : { url: withoutSecrets(config.url), method: config.method, baseURL: withoutSecrets(config.baseURL), timeout: config.timeout },
    };
  }
}

export class CanceledError extends AxiosError {
  constructor(message?: string | null, config?: InternalAxiosRequestConfig, request?: AxiosRequestInfo, cause?: unknown) {
    super(message ?? "canceled", AxiosError.ERR_CANCELED, config, request, undefined, cause);
    this.name = "CanceledError";
  }
}

export function isCancel(value: unknown): value is CanceledError {
  return value instanceof CanceledError;
}

/** With a `T`, also that the body of the answer, where there is one, has its form: `isAxiosError<Problem>(error)`. */
export function isAxiosError<T = unknown>(value: unknown, read?: JsonReader<T>): value is AxiosError<T> {
  if (!(value instanceof AxiosError)) return false;
  if (value.response === undefined) return true;
  const data: unknown = value.response.data;
  try {
    jsonReader(read)(JSON.stringify(data) ?? "null");
    return true;
  } catch {
    return false;
  }
}
