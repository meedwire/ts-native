/**
 * The API of axios 1 (https://github.com/axios/axios, MIT, see LICENSE.md) over the `fetch` of ts-native, written from its behaviour.
 * What is the same, what differs and what is out: documentation/guide/axios.md.
 */
import { axios as instance } from "./axios.ts";
import { mergeConfig } from "./config.ts";
import { AxiosError, CanceledError, isAxiosError, isCancel } from "./error.ts";
import { toFormData } from "./form.ts";
import { AxiosHeaders } from "./headers.ts";
import { HttpStatusCode } from "./status.ts";
import type { AxiosInstance } from "./types.ts";

export interface AxiosStatic extends AxiosInstance {
  readonly isAxiosError: typeof isAxiosError;
  readonly isCancel: typeof isCancel;
  readonly all: typeof all;
}

export function all<T>(values: readonly (T | Promise<T>)[]): Promise<T[]> {
  return Promise.all(values);
}

const axios: AxiosStatic = Object.assign(instance, { isAxiosError, isCancel, all });

export default axios;
export const create: AxiosInstance["create"] = axios.create;
export { AxiosError, AxiosHeaders, CanceledError, HttpStatusCode, isAxiosError, isCancel, mergeConfig, toFormData };
export type { AxiosErrorReport } from "./error.ts";
export type { AxiosHeaderMatcher } from "./headers.ts";
export type {
  AxiosAdapter, AxiosBasicCredentials, AxiosBodyCall, AxiosCall, AxiosDefaults, AxiosHeaderValue, AxiosInstance, AxiosInterceptorManager, AxiosInterceptorOptions,
  AxiosProgressEvent, AxiosPromise, AxiosRequestCall, AxiosRequestConfig, AxiosRequestHeaders, AxiosRequestInfo, AxiosRequestTransformer, AxiosResponse, AxiosResponseHeaders,
  AxiosResponseTransformer, CreateAxiosDefaults, CustomParamsSerializer, FormSerializerOptions, HeadersDefaults, InternalAxiosRequestConfig, Method, ParamsSerializerOptions,
  RawAxiosHeaders, RawAxiosRequestHeaders, ResponseType,
} from "./types.ts";
