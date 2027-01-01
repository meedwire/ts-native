/** The body of an answer in the form of the `T` that was asked for: `data` is a `T`, or the request fails. */
import { JSON, jsonReader } from "native:json";
import type { JsonReader } from "native:json";
import { AxiosError } from "./error.ts";
import type { AxiosResponse } from "./types.ts";

/** With what the reader says: where in the body, and what kind of thing was there, never what it was. */
const refused = (response: AxiosResponse, cause: unknown): AxiosError =>
  new AxiosError(`The body of the answer does not have the form that was asked for${cause instanceof Error ? `: ${cause.message}` : ""}`, AxiosError.ERR_BAD_RESPONSE, response.config, response.request, response, cause);

/** The last reader asked, and what it said: a refusal costs an error, and the calls of a program read the same few forms. */
let asked: { read: JsonReader<unknown>; all: boolean } | null = null;

/** Whether `read` takes any JSON (`T` is `unknown`): no other `T` takes both a number and a list. */
function takesAll(read: JsonReader<unknown>): boolean {
  if (asked !== null && asked.read === read) return asked.all;
  let all = true;
  try {
    read("0");
    read("[]");
  } catch {
    all = false;
  }
  asked = { read, all };
  return all;
}

const isBinary = (data: unknown): boolean => data instanceof ArrayBuffer || data instanceof Blob || data instanceof FormData || data instanceof ReadableStream;

/** What `responseType` promises when the call names no `T`. */
function isOfType({ data, config }: AxiosResponse): boolean {
  switch (config.responseType) {
    case "arraybuffer": return data instanceof ArrayBuffer;
    case "blob": return data instanceof Blob;
    case "formdata": return data instanceof FormData;
    case "stream": return data instanceof ReadableStream;
    case "text": return typeof data === "string";
    default: return false;
  }
}

/** The JSON of the text of an answer, read once, straight into its form. */
export function readText(text: string, response: AxiosResponse, read: JsonReader<unknown>): unknown {
  if (text !== "") {
    try {
      return read(text);
    } catch (error) {
      let isJson = true;
      try {
        response.data = JSON.parse(text);
      } catch {
        isJson = false;
      }
      if (isJson) throw refused(response, error);
    }
  }
  return conform(response, read);
}

/** What the interceptors and the transforms left in `data`, checked. */
export function conform(response: AxiosResponse, given: JsonReader<unknown> | undefined): unknown {
  const data = response.data;
  if (given === undefined && isOfType(response)) return data;
  if (given === undefined && !readsJson(response)) throw refused(response, undefined);
  const read = jsonReader(given);
  if (takesAll(read)) return data;
  if (isBinary(data)) throw refused(response, undefined);
  try {
    return read(JSON.stringify(data) ?? "null");
  } catch (error) {
    throw refused(response, error);
  }
}

const readsJson = ({ config }: AxiosResponse): boolean => config.responseType === undefined || config.responseType === "json";
