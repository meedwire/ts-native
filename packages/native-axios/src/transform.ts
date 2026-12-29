import { JSON } from "native:json";
import "native:string";
import { AxiosError } from "./error.ts";
import { toFormData, toURLEncodedForm } from "./form.ts";
import type { AxiosHeaders } from "./headers.ts";
import type { AxiosRequestTransformer, AxiosResponseTransformer, InternalAxiosRequestConfig } from "./types.ts";

const parses = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** The body of a request in what `fetch` sends, and its `Content-Type`. */
export const transformRequest: AxiosRequestTransformer = (data, headers, config) => {
  const given = headers.getContentType(), type = typeof given === "string" ? given : "", asJson = type.includes("application/json");
  if (data instanceof FormData) {
    if (asJson) throw new AxiosError("A FormData does not go as application/json: leave the Content-Type out", AxiosError.ERR_NOT_SUPPORT, config);
    return data;
  }
  if (data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data) || data instanceof ReadableStream) return data;
  if (data instanceof URLSearchParams) {
    headers.setContentType("application/x-www-form-urlencoded;charset=utf-8", false);
    return data.toString();
  }
  const isObject = typeof data === "object" && data !== null;
  if (isObject && type.includes("application/x-www-form-urlencoded")) return toURLEncodedForm(data, config.formSerializer);
  if (isObject && type.includes("multipart/form-data")) return toFormData(data, undefined, config.formSerializer);
  if (!isObject && !asJson) return data;
  headers.setContentType("application/json", false);
  // A text that is already JSON goes as it is, and so does the body of a request that is sent again.
  return typeof data === "string" && parses(data) ? data.trim() : JSON.stringify(data);
};

/** The JSON of a text; a text that is not JSON stays a text. */
export const transformResponse: AxiosResponseTransformer = (data, _headers, _status, config) => {
  if (typeof data !== "string" || data === "" || (config.responseType !== undefined && config.responseType !== "json")) return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
};

export function applyRequest(config: InternalAxiosRequestConfig): unknown {
  const how = config.transformRequest;
  let data = config.data;
  for (const one of how === undefined ? [] : Array.isArray(how) ? how : [how]) if (data !== undefined || one !== transformRequest) data = one(data, config.headers, config);
  return data;
}

export function applyResponse(data: unknown, headers: AxiosHeaders, status: number, config: InternalAxiosRequestConfig): unknown {
  const how = config.transformResponse;
  let out = data;
  for (const one of how === undefined ? [] : Array.isArray(how) ? how : [how]) out = one(out, headers, status, config);
  return out;
}

/** Whether the only thing done to an answer is to read its JSON: it can then be read once, straight into the form that was asked for. */
export function onlyReadsJson(config: InternalAxiosRequestConfig): boolean {
  const how = config.transformResponse;
  return Array.isArray(how) ? how.length === 1 && how[0] === transformResponse : how === transformResponse;
}
