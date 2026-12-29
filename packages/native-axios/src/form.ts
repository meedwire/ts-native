/** An object as the pairs of a form or of a query: `a[b]=1`, `list[]=x`. */
import { Date } from "native:date";
import { JSON } from "native:json";
import "native:string";
import { AxiosError } from "./error.ts";
import type { FormSerializerOptions } from "./types.ts";

type Part = string | Blob;
type Append = (name: string, value: Part) => void;

const MAX_DEPTH = 100;

/** A list or an object to go into, and not a value: a date, a file and bytes are values. */
function isBranch(value: unknown): value is object {
  return typeof value === "object" && value !== null && !(value instanceof Date) && !(value instanceof Blob) && !(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value);
}

function toPart(value: unknown): Part {
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Blob) return value;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return new Blob([value]);
  return String(value);
}

const bare = (key: string): string => (key.endsWith("[]") ? key.slice(0, -2) : key);

/** The name of what is at `path`. */
function nameOf(path: readonly string[], dots: boolean): string {
  if (path.length === 1) return path[0] ?? "";
  const names = path.map(bare);
  return dots ? names.join(".") : names.map((one, at) => (at === 0 ? one : `[${one}]`)).join("");
}

export function eachPair(source: object, append: Append, options: FormSerializerOptions | undefined): void {
  const dots = options?.dots ?? false, indexes = options?.indexes === undefined ? false : options.indexes, maxDepth = options?.maxDepth ?? MAX_DEPTH;
  const visit = (branch: object, path: readonly string[]): void => {
    if (path.length > maxDepth) throw new AxiosError(`Object is too deeply nested (${path.length} levels). Max depth: ${maxDepth}`, AxiosError.ERR_FORM_DATA_DEPTH_EXCEEDED);
    for (const [given, value] of Object.entries(branch)) {
      if (value === undefined || value === null) continue;
      const key = given.trim();
      if (path.length === 0 && isBranch(value)) {
        if (key.endsWith("{}")) {
          append(options?.metaTokens === false ? key.slice(0, -2) : key, JSON.stringify(value) ?? "");
          continue;
        }
        if (Array.isArray(value) && (key.endsWith("[]") || !value.some(isBranch))) {
          const name = bare(key);
          value.forEach((one: unknown, at: number) => {
            if (one === undefined || one === null) return;
            append(indexes === true ? nameOf([name, String(at)], dots) : indexes === null ? name : `${name}[]`, toPart(one));
          });
          continue;
        }
      }
      if (isBranch(value)) visit(value, [...path, key]);
      else append(nameOf([...path, key], dots), toPart(value));
    }
  };
  visit(source, []);
}

export function toFormData(source: object, form?: FormData, options?: FormSerializerOptions): FormData {
  const out = form ?? new FormData();
  eachPair(source, (name, value) => {
    if (typeof value === "string") out.append(name, value);
    else out.append(name, value);
  }, options);
  return out;
}

/** The text of a part that goes in an address or in a form of texts, where bytes have no place. */
export function textOf(name: string, part: Part): string {
  if (typeof part === "string") return part;
  throw new AxiosError(`${name} has bytes, that only go in a FormData`, AxiosError.ERR_NOT_SUPPORT);
}

export function toURLEncodedForm(source: object, options: FormSerializerOptions | undefined): string {
  const out = new URLSearchParams();
  eachPair(source, (name, value) => out.append(name, textOf(name, value)), options);
  return out.toString();
}
