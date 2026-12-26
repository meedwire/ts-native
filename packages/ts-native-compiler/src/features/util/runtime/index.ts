/**
 * native:util — the parts of Node's `util` the programs and the ported tests use
 * (KNOWN_ISSUES §121): `inspect` (Node's layout: 80-column break, arrays of more
 * than six entries grouped in columns, depth 2), `format` (`%s %d %i %f %j %o %O
 * %c %%`), `debuglog` (NODE_DEBUG) and `promisify`.
 *
 * Not here: class names (`Foo { a: 1 }` prints as `{ a: 1 }`: a class object has
 * no `name` in ts-native), function names, Map/Set/Buffer contents, getters,
 * `showHidden`, colors and `util.inspect.custom`.
 */
import { __ntsc_array_push_native, __ntsc_json_object_keys_api } from "native:ts";
import { __ntsc_process_emit_warning, __ntsc_process_env_value, __ntsc_process_pid, __ntsc_process_write_stderr } from "native:process";
import "native:string";

export interface __NtscUtilInspectOptions {
  depth?: number | null;
  breakLength?: number;
  compact?: number;
  /** Arrays also show `[length]: n` (the only hidden property here). */
  showHidden?: boolean;
}

interface __NtscUtilContext {
  depth: number;
  breakLength: number;
  compact: number;
  indentationLvl: number;
  currentDepth: number;
  seen: unknown[];
  circular: unknown[];
  showHidden: boolean;
}

const __NTSC_UTIL_MAX_ARRAY_LENGTH = 100;

function __ntsc_util_repeat(text: string, count: number): string {
  let out = "";
  let index = 0;
  while (index < count) {
    out = out + text;
    index += 1;
  }
  return out;
}

function __ntsc_util_pad_start(text: string, width: number): string {
  return text.length >= width ? text : __ntsc_util_repeat(" ", width - text.length) + text;
}

function __ntsc_util_pad_end(text: string, width: number): string {
  return text.length >= width ? text : text + __ntsc_util_repeat(" ", width - text.length);
}

function __ntsc_util_hex2(code: number): string {
  const digits = "0123456789ABCDEF";
  return digits.charAt(Math.floor(code / 16)) + digits.charAt(code % 16);
}

/** Node's strEscape: single quotes unless the text has them (then " or `), control characters escaped. */
function __ntsc_util_quote(text: string): string {
  let quote = "'";
  if (text.byteIndexOf("'") >= 0) {
    if (text.byteIndexOf("\"") < 0) quote = "\"";
    else if (text.byteIndexOf("`") < 0 && text.byteIndexOf("${") < 0) quote = "`";
  }
  let out = "";
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    const char = text.byteSlice(index, index + 1);
    if (char === quote || code === 92) out = out + "\\" + char;
    else if (code === 10) out = out + "\\n";
    else if (code === 9) out = out + "\\t";
    else if (code === 13) out = out + "\\r";
    else if (code === 8) out = out + "\\b";
    else if (code === 12) out = out + "\\f";
    else if (code < 32 || code === 127) out = out + "\\x" + __ntsc_util_hex2(code);
    else out = out + char;
    index += 1;
  }
  return quote + out + quote;
}

/** A property key: bare when it matches /^[a-zA-Z_][a-zA-Z_0-9]*$/, quoted otherwise. */
function __ntsc_util_key(key: string): string {
  if (key.byteLength === 0) return "''";
  let index = 0;
  while (index < key.byteLength) {
    const code = key.byteAt(index);
    const letter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
    const digit = code >= 48 && code <= 57;
    if (!letter && !(digit && index > 0)) return __ntsc_util_quote(key);
    index += 1;
  }
  return key;
}

function __ntsc_util_number(value: number): string {
  return 1 / value === -Infinity ? "-0" : "" + value;
}

function __ntsc_util_is_below_break_length(ctx: __NtscUtilContext, output: string[], start: number): boolean {
  let totalLength = output.length + start;
  if (totalLength + output.length > ctx.breakLength) return false;
  let index = 0;
  while (index < output.length) {
    totalLength += output[index]!.length;
    if (totalLength > ctx.breakLength) return false;
    index += 1;
  }
  return true;
}

/** Node's groupArrayElements: more than six entries line up in columns. */
function __ntsc_util_group(ctx: __NtscUtilContext, output: string[], value: unknown[]): string[] {
  let totalLength = 0;
  let maxLength = 0;
  let outputLength = output.length;
  if (value.length > __NTSC_UTIL_MAX_ARRAY_LENGTH) outputLength -= 1;
  const separatorSpace = 2;
  const dataLen: number[] = [];
  let index = 0;
  while (index < outputLength) {
    const len = output[index]!.length;
    __ntsc_array_push_native(dataLen, len);
    totalLength += len + separatorSpace;
    if (maxLength < len) maxLength = len;
    index += 1;
  }
  const actualMax = maxLength + separatorSpace;
  if (actualMax * 3 + ctx.indentationLvl < ctx.breakLength && (totalLength / actualMax > 5 || maxLength <= 6)) {
    const averageBias = Math.sqrt(actualMax - totalLength / output.length);
    let biasedMax = actualMax - 3 - averageBias;
    if (biasedMax < 1) biasedMax = 1;
    let columns = Math.round(Math.sqrt(2.5 * biasedMax * outputLength) / biasedMax);
    const byWidth = Math.floor((ctx.breakLength - ctx.indentationLvl) / actualMax);
    if (byWidth < columns) columns = byWidth;
    if (ctx.compact * 4 < columns) columns = ctx.compact * 4;
    if (15 < columns) columns = 15;
    if (columns <= 1) return output;
    const maxLineLength: number[] = [];
    let column = 0;
    while (column < columns) {
      let lineLength = 0;
      let row = column;
      while (row < output.length) {
        if (dataLen[row] !== undefined && dataLen[row]! > lineLength) lineLength = dataLen[row]!;
        row += columns;
      }
      __ntsc_array_push_native(maxLineLength, lineLength + separatorSpace);
      column += 1;
    }
    let numbers = true;
    index = 0;
    while (index < value.length && index < outputLength) {
      if (typeof value[index] !== "number" && typeof value[index] !== "bigint") {
        numbers = false;
        break;
      }
      index += 1;
    }
    const grouped: string[] = [];
    let start = 0;
    while (start < outputLength) {
      const max = start + columns < outputLength ? start + columns : outputLength;
      let line = "";
      let entry = start;
      while (entry < max - 1) {
        const cell = output[entry]! + ", ";
        line = line + (numbers ? __ntsc_util_pad_start(cell, maxLineLength[entry - start]!) : __ntsc_util_pad_end(cell, maxLineLength[entry - start]!));
        entry += 1;
      }
      line = line + (numbers ? __ntsc_util_pad_start(output[entry]!, maxLineLength[entry - start]! - separatorSpace) : output[entry]!);
      __ntsc_array_push_native(grouped, line);
      start += columns;
    }
    if (value.length > __NTSC_UTIL_MAX_ARRAY_LENGTH) __ntsc_array_push_native(grouped, output[outputLength]!);
    return grouped;
  }
  return output;
}

/** Node's reduceToSingleString with compact = 3. */
function __ntsc_util_reduce(ctx: __NtscUtilContext, output: string[], open: string, close: string, isArray: boolean, recurseTimes: number, value: unknown[] | null, base: string = ""): string {
  const entries = output.length;
  const prefix = base.byteLength > 0 ? base + " " : "";
  let lines = output;
  if (isArray && entries > 6 && value !== null) lines = __ntsc_util_group(ctx, output, value);
  if (ctx.currentDepth - recurseTimes < ctx.compact && entries === lines.length) {
    const start = lines.length + ctx.indentationLvl + open.length + base.length + 10;
    if (__ntsc_util_is_below_break_length(ctx, lines, start)) {
      const joined = lines.join(", ");
      if (joined.byteIndexOf("\n") < 0) return prefix + open + " " + joined + " " + close;
    }
  }
  const indentation = "\n" + __ntsc_util_repeat(" ", ctx.indentationLvl);
  return prefix + open + indentation + "  " + lines.join("," + indentation + "  ") + indentation + close;
}

function __ntsc_util_seen_index(list: unknown[], value: unknown): number {
  let index = 0;
  while (index < list.length) {
    if (list[index] === value) return index;
    index += 1;
  }
  return -1;
}

function __ntsc_util_format_value(ctx: __NtscUtilContext, value: unknown, recurseTimes: number, nested: boolean): string {
  if (typeof value === "string") return __ntsc_util_quote(value);
  if (typeof value === "number") return __ntsc_util_number(value);
  if (typeof value === "bigint") return "" + value + "n";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "function") return "[Function (anonymous)]";
  if (typeof value !== "object") return "" + value;
  if (__ntsc_util_seen_index(ctx.seen, value) >= 0) {
    let ref = __ntsc_util_seen_index(ctx.circular, value);
    if (ref < 0) {
      __ntsc_array_push_native(ctx.circular, value);
      ref = ctx.circular.length - 1;
    }
    return "[Circular *" + (ref + 1) + "]";
  }
  // There is no stack trace: Node's own form for an error whose `stack` has no frames,
  // `[Name: message]`, followed by the own properties (`code` ...) between braces.
  const base = value instanceof Error ? "[" + value.name + (value.message.byteLength > 0 ? ": " + value.message : "") + "]" : "";
  const isArray = Array.isArray(value);
  const keys: string[] = [];
  if (!isArray) {
    const own = Object.keys(value);
    let at = 0;
    while (at < own.length) {
      const key = own[at]!;
      if (base.byteLength === 0 || (key !== "name" && key !== "message" && key !== "stack")) __ntsc_array_push_native(keys, key);
      at += 1;
    }
  }
  if (isArray && (value as unknown[]).length === 0) return ctx.showHidden ? "[ [length]: 0 ]" : "[]";
  if (!isArray && keys.length === 0) return base.byteLength > 0 ? base : "{}";
  if (recurseTimes > ctx.depth) return base.byteLength > 0 ? base : isArray ? "[Array]" : "[Object]";
  const depth = recurseTimes + 1;
  __ntsc_array_push_native(ctx.seen, value);
  ctx.currentDepth = depth;
  const output: string[] = [];
  if (isArray) {
    const list = value as unknown[];
    const shown = list.length > __NTSC_UTIL_MAX_ARRAY_LENGTH ? __NTSC_UTIL_MAX_ARRAY_LENGTH : list.length;
    let index = 0;
    while (index < shown) {
      ctx.indentationLvl += 2;
      __ntsc_array_push_native(output, __ntsc_util_format_value(ctx, list[index], depth, true));
      ctx.indentationLvl -= 2;
      index += 1;
    }
    if (list.length > shown) {
      const rest = list.length - shown;
      __ntsc_array_push_native(output, "... " + rest + " more item" + (rest > 1 ? "s" : ""));
    }
    if (ctx.showHidden) __ntsc_array_push_native(output, "[length]: " + list.length);
  } else {
    const record = value as Record<string, unknown>;
    let index = 0;
    while (index < keys.length) {
      const key = keys[index]!;
      ctx.indentationLvl += 2;
      __ntsc_array_push_native(output, __ntsc_util_key(key) + ": " + __ntsc_util_format_value(ctx, record[key], depth, true));
      ctx.indentationLvl -= 2;
      index += 1;
    }
  }
  ctx.seen.pop();
  const result = __ntsc_util_reduce(ctx, output, isArray ? "[" : "{", isArray ? "]" : "}", isArray, depth, isArray ? value as unknown[] : null, base);
  const ref = __ntsc_util_seen_index(ctx.circular, value);
  if (ref >= 0) return "<ref *" + (ref + 1) + "> " + result;
  if (nested) return result;
  return result;
}

/** util.inspect(value[, options]). */
export function __ntsc_util_inspect(value: unknown, options?: __NtscUtilInspectOptions): string {
  const depthOption = options === undefined ? undefined : options.depth;
  const ctx: __NtscUtilContext = {
    depth: depthOption === undefined ? 2 : depthOption === null ? Infinity : depthOption,
    breakLength: options === undefined || options.breakLength === undefined ? 80 : options.breakLength,
    compact: options === undefined || options.compact === undefined ? 3 : options.compact,
    indentationLvl: 0,
    currentDepth: 0,
    seen: [],
    circular: [],
    showHidden: options !== undefined && options.showHidden === true,
  };
  return __ntsc_util_format_value(ctx, value, 0, false);
}

/** JSON text of a string (quotes, backslash and control characters escaped). */
function __ntsc_util_json_string(text: string): string {
  let out = "\"";
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if (code === 34) out = out + "\\\"";
    else if (code === 92) out = out + "\\\\";
    else if (code === 10) out = out + "\\n";
    else if (code === 13) out = out + "\\r";
    else if (code === 9) out = out + "\\t";
    else if (code === 8) out = out + "\\b";
    else if (code === 12) out = out + "\\f";
    else if (code < 32) out = out + "\\u00" + __ntsc_util_hex2(code).toLowerCase();
    else out = out + text.byteSlice(index, index + 1);
    index += 1;
  }
  return out + "\"";
}

/** `%j`: JSON.stringify of the value; undefined (or a function) when it has no JSON. */
function __ntsc_util_json(value: unknown, seen: unknown[]): string | undefined {
  if (value === null) return "null";
  if (typeof value === "string") return __ntsc_util_json_string(value);
  if (typeof value === "number") return isFinite(value) ? "" + value : "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value !== "object") return undefined;
  if (__ntsc_util_seen_index(seen, value) >= 0) return "[Circular]";
  __ntsc_array_push_native(seen, value);
  let out = "";
  if (Array.isArray(value)) {
    const list = value as unknown[];
    let index = 0;
    while (index < list.length) {
      const item = __ntsc_util_json(list[index], seen);
      out = out + (index > 0 ? "," : "") + (item === undefined ? "null" : item);
      index += 1;
    }
    seen.pop();
    return "[" + out + "]";
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(value);
  let index = 0;
  let first = true;
  while (index < keys.length) {
    const item = __ntsc_util_json(record[keys[index]!], seen);
    if (item !== undefined) {
      out = out + (first ? "" : ",") + __ntsc_util_json_string(keys[index]!) + ":" + item;
      first = false;
    }
    index += 1;
  }
  seen.pop();
  return "{" + out + "}";
}

/** `%s`: a string as is, -0 and bigint as inspect prints them, an object inspected at depth 0. */
function __ntsc_util_format_s(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return __ntsc_util_number(value);
  if (typeof value === "bigint") return "" + value + "n";
  if (typeof value === "object" && value !== null && !(value instanceof Error)) return __ntsc_util_inspect(value, { depth: 0 });
  if (value instanceof Error) return value.name + (value.message.byteLength > 0 ? ": " + value.message : "");
  return "" + value;
}

function __ntsc_util_to_number(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === null) return 0;
  return NaN;
}

/** util.format(format, ...args), as Node's formatWithOptions without colors. */
export function __ntsc_util_format(...args: unknown[]): string {
  if (args.length === 0) return "";
  const first = args[0];
  let next = 1;
  let out = "";
  if (typeof first === "string") {
    if (args.length === 1) return first;
    let last = 0;
    let index = 0;
    while (index < first.byteLength - 1) {
      if (first.byteAt(index) === 37) {
        const code = first.byteAt(index + 1);
        if (next !== args.length) {
          let piece: string | null = null;
          if (code === 115) piece = __ntsc_util_format_s(args[next]);
          else if (code === 106) piece = __ntsc_util_json(args[next], []) ?? "undefined";
          else if (code === 100) {
            const value = args[next];
            piece = typeof value === "bigint" ? "" + value + "n" : __ntsc_util_number(__ntsc_util_to_number(value));
          } else if (code === 79) piece = __ntsc_util_inspect(args[next]);
          else if (code === 111) piece = __ntsc_util_inspect(args[next], { depth: 4, showHidden: true });
          else if (code === 105) {
            const value = args[next];
            piece = typeof value === "bigint" ? "" + value + "n" : __ntsc_util_number(parseInt("" + value, 10));
          } else if (code === 102) piece = __ntsc_util_number(parseFloat("" + args[next]));
          else if (code === 99) piece = "";
          if (piece !== null) {
            if (last !== index) out = out + first.byteSlice(last, index);
            out = out + piece;
            next += 1;
            last = index + 2;
            index += 2;
            continue;
          }
        }
        if (code === 37) {
          out = out + first.byteSlice(last, index) + "%";
          last = index + 2;
          index += 2;
          continue;
        }
      }
      index += 1;
    }
    if (last !== 0) {
      if (last < first.byteLength) out = out + first.byteSlice(last);
    } else {
      out = first;
    }
  } else {
    next = 0;
  }
  let join = typeof first === "string" ? " " : "";
  while (next < args.length) {
    const value = args[next];
    out = out + join + (typeof value === "string" ? value : __ntsc_util_inspect(value));
    join = " ";
    next += 1;
  }
  return out;
}

/** A NODE_DEBUG entry matches the whole section, `*` standing for any run (Node's regex). */
function __ntsc_util_debug_matches(pattern: string, section: string): boolean {
  let p = 0;
  let t = 0;
  let starP = -1;
  let starT = 0;
  while (t < section.byteLength) {
    if (p < pattern.byteLength && pattern.byteSlice(p, p + 1) === section.byteSlice(t, t + 1)) {
      p += 1;
      t += 1;
    } else if (p < pattern.byteLength && pattern.byteSlice(p, p + 1) === "*") {
      starP = p;
      starT = t;
      p += 1;
    } else if (starP >= 0) {
      p = starP + 1;
      starT += 1;
      t = starT;
    } else {
      return false;
    }
  }
  while (p < pattern.byteLength && pattern.byteSlice(p, p + 1) === "*") p += 1;
  return p === pattern.byteLength;
}

function __ntsc_util_debug_enabled(section: string): boolean {
  const raw = __ntsc_process_env_value("NODE_DEBUG");
  if (raw === undefined || raw === "") return false;
  // Declared string: the raw function is untyped here, and string methods lower by the declared type.
  const setting: string = raw;
  const upper = section.toUpperCase();
  const parts = setting.toUpperCase().split(",");
  let index = 0;
  while (index < parts.length) {
    if (__ntsc_util_debug_matches(parts[index]!, upper)) return true;
    index += 1;
  }
  return false;
}

/**
 * util.debuglog(section): a function that prints `SECTION pid: message` to
 * stderr when NODE_DEBUG names the section (decided at the first call, as in
 * Node), and does nothing otherwise.
 */
export function __ntsc_util_debuglog(section: string): (...args: unknown[]) => void {
  let decided = false;
  let enabled = false;
  const upper = section.toUpperCase();
  return (...args: unknown[]): void => {
    if (!decided) {
      enabled = __ntsc_util_debug_enabled(section);
      decided = true;
    }
    if (!enabled) return;
    __ntsc_process_write_stderr(upper + " " + __ntsc_process_pid() + ": " + __ntsc_util_format(...args) + "\n");
  };
}

/** util.promisify(fn): calls fn with a Node-style callback and settles with its error or value. */
export function __ntsc_util_promisify<T>(fn: (...args: unknown[]) => void): (...args: unknown[]) => Promise<T> {
  if (typeof fn !== "function") throw new TypeError("The \"original\" argument must be of type function");
  return (...args: unknown[]): Promise<T> => new Promise<T>((resolve, reject) => {
    fn(...args, (error: unknown, value: T): void => {
      if (error !== null && error !== undefined) reject(error);
      else resolve(value);
    });
  });
}

let __ntsc_util_extend_warned = false;

/**
 * Node's util._extend (DEP0060, warned once): the source's own keys copied onto
 * the target, last key first, as its `while (i--)` loop; a non-object source
 * leaves the target as it is.
 */
export function __ntsc_util_extend<T>(target: T, source: unknown): T {
  if (!__ntsc_util_extend_warned) {
    __ntsc_util_extend_warned = true;
    __ntsc_process_emit_warning("The `util._extend` API is deprecated. Please use Object.assign() instead.", "DeprecationWarning", "DEP0060");
  }
  if (source === null || typeof source !== "object") return target;
  const from = source as Record<string, unknown>;
  const into = target as unknown as Record<string, unknown>;
  const keys = __ntsc_json_object_keys_api(from);
  let index = keys.length;
  while (index > 0) {
    index -= 1;
    into[keys[index]!] = from[keys[index]!];
  }
  return target;
}

const __ntsc_util = {
  inspect: __ntsc_util_inspect,
  format: __ntsc_util_format,
  debuglog: __ntsc_util_debuglog,
  promisify: __ntsc_util_promisify,
  _extend: __ntsc_util_extend,
};

export {
  __ntsc_util_inspect as inspect,
  __ntsc_util_format as format,
  __ntsc_util_debuglog as debuglog,
  __ntsc_util_debuglog as debug,
  __ntsc_util_promisify as promisify,
  __ntsc_util_extend as _extend,
};
export default __ntsc_util;
