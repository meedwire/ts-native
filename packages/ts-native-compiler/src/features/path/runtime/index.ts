/**
 * native:path runtime: Node's `path.posix` (lib/path.js), woven only when a
 * source imports native:path. Every path is a byte string; the separator is '/'
 * and the delimiter ':'. `path.win32` is not provided.
 */
import { __ntsc_process_cwd } from "native:process";
import { __ntsc_errors_received } from "native:errors";

const __NTSC_PATH_SLASH = 47;
const __NTSC_PATH_DOT = 46;

/** Node's validateString: TypeError ERR_INVALID_ARG_TYPE unless `value` is a string. */
function __ntsc_path_check(value: unknown, name: string): string {
  if (typeof value === "string") return value;
  const error = new TypeError("The \"" + name + "\" argument must be of type string. Received " + __ntsc_errors_received(value));
  (error as unknown as Record<string, unknown>)["code"] = "ERR_INVALID_ARG_TYPE";
  throw error;
}

/** Resolves '.' and '..' segments; `allowAboveRoot` keeps leading '..'. */
function __ntsc_path_normalize_string(path: string, allowAboveRoot: boolean): string {
  let res = "";
  let lastSegmentLength = 0;
  let lastSlash = -1;
  let dots = 0;
  let code = 0;
  let i = 0;
  while (i <= path.byteLength) {
    if (i < path.byteLength) code = path.byteAt(i);
    else if (code === __NTSC_PATH_SLASH) break;
    else code = __NTSC_PATH_SLASH;
    if (code === __NTSC_PATH_SLASH) {
      if (lastSlash === i - 1 || dots === 1) {
        // Empty segment or '.': nothing to add.
      } else if (dots === 2) {
        let handled = false;
        if (res.byteLength < 2 || lastSegmentLength !== 2 ||
            res.byteAt(res.byteLength - 1) !== __NTSC_PATH_DOT ||
            res.byteAt(res.byteLength - 2) !== __NTSC_PATH_DOT) {
          if (res.byteLength > 2) {
            const lastSlashIndex = res.byteLastIndexOf("/");
            if (lastSlashIndex === -1) {
              res = "";
              lastSegmentLength = 0;
            } else {
              res = res.byteSlice(0, lastSlashIndex);
              lastSegmentLength = res.byteLength - 1 - res.byteLastIndexOf("/");
            }
            handled = true;
          } else if (res.byteLength !== 0) {
            res = "";
            lastSegmentLength = 0;
            handled = true;
          }
        }
        if (!handled && allowAboveRoot) {
          res += res.byteLength > 0 ? "/.." : "..";
          lastSegmentLength = 2;
        }
      } else {
        if (res.byteLength > 0) res += "/" + path.byteSlice(lastSlash + 1, i);
        else res = path.byteSlice(lastSlash + 1, i);
        lastSegmentLength = i - lastSlash - 1;
      }
      lastSlash = i;
      dots = 0;
    } else if (code === __NTSC_PATH_DOT && dots !== -1) {
      dots += 1;
    } else {
      dots = -1;
    }
    i += 1;
  }
  return res;
}

function __ntsc_path_resolve(...paths: unknown[]): string {
  let resolvedPath = "";
  let resolvedAbsolute = false;
  let i = paths.length - 1;
  while (i >= -1 && !resolvedAbsolute) {
    // A raw import from another runtime arrives untyped: the declared type keeps string methods.
    const path: string = i >= 0 ? __ntsc_path_check(paths[i], "paths[" + i + "]") : __ntsc_process_cwd();
    i -= 1;
    if (path.byteLength === 0) continue;
    resolvedPath = path + "/" + resolvedPath;
    resolvedAbsolute = path.byteAt(0) === __NTSC_PATH_SLASH;
  }
  resolvedPath = __ntsc_path_normalize_string(resolvedPath, !resolvedAbsolute);
  if (resolvedAbsolute) return "/" + resolvedPath;
  return resolvedPath.byteLength > 0 ? resolvedPath : ".";
}

function __ntsc_path_normalize(input: unknown): string {
  let path = __ntsc_path_check(input, "path");
  if (path.byteLength === 0) return ".";
  const isAbsolute = path.byteAt(0) === __NTSC_PATH_SLASH;
  const trailingSeparator = path.byteAt(path.byteLength - 1) === __NTSC_PATH_SLASH;
  path = __ntsc_path_normalize_string(path, !isAbsolute);
  if (path.byteLength === 0) {
    if (isAbsolute) return "/";
    return trailingSeparator ? "./" : ".";
  }
  if (trailingSeparator) path += "/";
  return isAbsolute ? "/" + path : path;
}

function __ntsc_path_is_absolute(input: unknown): boolean {
  const path = __ntsc_path_check(input, "path");
  return path.byteLength > 0 && path.byteAt(0) === __NTSC_PATH_SLASH;
}

function __ntsc_path_join(...paths: unknown[]): string {
  if (paths.length === 0) return ".";
  let joined = "";
  let index = 0;
  while (index < paths.length) {
    const arg = __ntsc_path_check(paths[index], "path");
    if (arg.byteLength > 0) joined = joined.byteLength === 0 ? arg : joined + "/" + arg;
    index += 1;
  }
  if (joined.byteLength === 0) return ".";
  return __ntsc_path_normalize(joined);
}

function __ntsc_path_relative(fromInput: unknown, toInput: unknown): string {
  let from = __ntsc_path_check(fromInput, "from");
  let to = __ntsc_path_check(toInput, "to");
  if (from === to) return "";
  from = __ntsc_path_resolve(from);
  to = __ntsc_path_resolve(to);
  if (from === to) return "";
  const fromStart = 1;
  const fromEnd = from.byteLength;
  const fromLen = fromEnd - fromStart;
  const toStart = 1;
  const toLen = to.byteLength - toStart;
  // The longest common path from the root.
  const length = fromLen < toLen ? fromLen : toLen;
  let lastCommonSep = -1;
  let i = 0;
  while (i < length) {
    const fromCode = from.byteAt(fromStart + i);
    if (fromCode !== to.byteAt(toStart + i)) break;
    else if (fromCode === __NTSC_PATH_SLASH) lastCommonSep = i;
    i += 1;
  }
  if (i === length) {
    if (toLen > length) {
      // `from` is the exact base of `to` ('/foo/bar' -> '/foo/bar/baz'), or the root.
      if (to.byteAt(toStart + i) === __NTSC_PATH_SLASH) return to.byteSlice(toStart + i + 1);
      if (i === 0) return to.byteSlice(toStart + i);
    } else if (fromLen > length) {
      // `to` is the exact base of `from` ('/foo/bar/baz' -> '/foo/bar'), or the root.
      if (from.byteAt(fromStart + i) === __NTSC_PATH_SLASH) lastCommonSep = i;
      else if (i === 0) lastCommonSep = 0;
    }
  }
  let out = "";
  i = fromStart + lastCommonSep + 1;
  while (i <= fromEnd) {
    if (i === fromEnd || from.byteAt(i) === __NTSC_PATH_SLASH) out += out.byteLength === 0 ? ".." : "/..";
    i += 1;
  }
  return out + to.byteSlice(toStart + lastCommonSep);
}

function __ntsc_path_to_namespaced_path(path: unknown): unknown {
  return path;
}

function __ntsc_path_dirname(input: unknown): string {
  const path = __ntsc_path_check(input, "path");
  if (path.byteLength === 0) return ".";
  const hasRoot = path.byteAt(0) === __NTSC_PATH_SLASH;
  let end = -1;
  let matchedSlash = true;
  let i = path.byteLength - 1;
  while (i >= 1) {
    if (path.byteAt(i) === __NTSC_PATH_SLASH) {
      if (!matchedSlash) {
        end = i;
        break;
      }
    } else {
      matchedSlash = false;
    }
    i -= 1;
  }
  if (end === -1) return hasRoot ? "/" : ".";
  if (hasRoot && end === 1) return "//";
  return path.byteSlice(0, end);
}

function __ntsc_path_basename(input: unknown, suffixInput?: unknown): string {
  const suffix = suffixInput === undefined ? undefined : __ntsc_path_check(suffixInput, "suffix");
  const path = __ntsc_path_check(input, "path");
  let start = 0;
  let end = -1;
  let matchedSlash = true;
  if (suffix !== undefined && suffix.byteLength > 0 && suffix.byteLength <= path.byteLength) {
    if (suffix === path) return "";
    let extIdx = suffix.byteLength - 1;
    let firstNonSlashEnd = -1;
    let i = path.byteLength - 1;
    while (i >= 0) {
      const code = path.byteAt(i);
      if (code === __NTSC_PATH_SLASH) {
        if (!matchedSlash) {
          start = i + 1;
          break;
        }
      } else {
        if (firstNonSlashEnd === -1) {
          matchedSlash = false;
          firstNonSlashEnd = i + 1;
        }
        if (extIdx >= 0) {
          if (code === suffix.byteAt(extIdx)) {
            extIdx -= 1;
            if (extIdx === -1) end = i;
          } else {
            extIdx = -1;
            end = firstNonSlashEnd;
          }
        }
      }
      i -= 1;
    }
    if (start === end) end = firstNonSlashEnd;
    else if (end === -1) end = path.byteLength;
    return path.byteSlice(start, end);
  }
  let i = path.byteLength - 1;
  while (i >= 0) {
    if (path.byteAt(i) === __NTSC_PATH_SLASH) {
      if (!matchedSlash) {
        start = i + 1;
        break;
      }
    } else if (end === -1) {
      matchedSlash = false;
      end = i + 1;
    }
    i -= 1;
  }
  if (end === -1) return "";
  return path.byteSlice(start, end);
}

/** The extension scan shared by extname and parse: [startDot, startPart, end, preDotState]. */
function __ntsc_path_scan_ext(path: string, stop: number): number[] {
  let startDot = -1;
  let startPart = 0;
  let end = -1;
  let matchedSlash = true;
  // 0: nothing seen before the first dot; 1: only dots; -1: something else.
  let preDotState = 0;
  let i = path.byteLength - 1;
  while (i >= stop) {
    const code = path.byteAt(i);
    if (code === __NTSC_PATH_SLASH) {
      if (!matchedSlash) {
        startPart = i + 1;
        break;
      }
      i -= 1;
      continue;
    }
    if (end === -1) {
      matchedSlash = false;
      end = i + 1;
    }
    if (code === __NTSC_PATH_DOT) {
      if (startDot === -1) startDot = i;
      else if (preDotState !== 1) preDotState = 1;
    } else if (startDot !== -1) {
      preDotState = -1;
    }
    i -= 1;
  }
  return [startDot, startPart, end, preDotState];
}

function __ntsc_path_no_ext(startDot: number, startPart: number, end: number, preDotState: number): boolean {
  // No dot; a non-dot right before the dot; or the last component is exactly '..'.
  return startDot === -1 || end === -1 || preDotState === 0 ||
    (preDotState === 1 && startDot === end - 1 && startDot === startPart + 1);
}

function __ntsc_path_extname(input: unknown): string {
  const path = __ntsc_path_check(input, "path");
  const scan = __ntsc_path_scan_ext(path, 0);
  if (__ntsc_path_no_ext(scan[0]!, scan[1]!, scan[2]!, scan[3]!)) return "";
  return path.byteSlice(scan[0]!, scan[2]!);
}

interface __NtscPathParsed {
  root: string;
  dir: string;
  base: string;
  ext: string;
  name: string;
}

function __ntsc_path_parse(input: unknown): __NtscPathParsed {
  const path = __ntsc_path_check(input, "path");
  const ret: __NtscPathParsed = { root: "", dir: "", base: "", ext: "", name: "" };
  if (path.byteLength === 0) return ret;
  const isAbsolute = path.byteAt(0) === __NTSC_PATH_SLASH;
  if (isAbsolute) ret.root = "/";
  const scan = __ntsc_path_scan_ext(path, isAbsolute ? 1 : 0);
  const startDot = scan[0]!;
  const startPart = scan[1]!;
  const end = scan[2]!;
  if (end !== -1) {
    const start = startPart === 0 && isAbsolute ? 1 : startPart;
    if (__ntsc_path_no_ext(startDot, startPart, end, scan[3]!)) {
      ret.base = path.byteSlice(start, end);
      ret.name = ret.base;
    } else {
      ret.name = path.byteSlice(start, startDot);
      ret.base = path.byteSlice(start, end);
      ret.ext = path.byteSlice(startDot, end);
    }
  }
  if (startPart > 0) ret.dir = path.byteSlice(0, startPart - 1);
  else if (isAbsolute) ret.dir = "/";
  return ret;
}

function __ntsc_path_field(object: Record<string, unknown>, name: string): string {
  const value = object[name];
  return typeof value === "string" ? value : "";
}

/** Node's _format('/', pathObject): dir (or root) + base (or name + ext). */
function __ntsc_path_format(pathObject: unknown): string {
  if (pathObject === null || typeof pathObject !== "object") {
    const error = new TypeError("The \"pathObject\" argument must be of type object. Received " + __ntsc_errors_received(pathObject));
    (error as unknown as Record<string, unknown>)["code"] = "ERR_INVALID_ARG_TYPE";
    throw error;
  }
  const object = pathObject as Record<string, unknown>;
  const root = __ntsc_path_field(object, "root");
  const dirField = __ntsc_path_field(object, "dir");
  const dir = dirField.byteLength > 0 ? dirField : root;
  const ext = __ntsc_path_field(object, "ext");
  const formattedExt = ext.byteLength === 0 ? "" : (ext.byteAt(0) === __NTSC_PATH_DOT ? "" : ".") + ext;
  const baseField = __ntsc_path_field(object, "base");
  const base = baseField.byteLength > 0 ? baseField : __ntsc_path_field(object, "name") + formattedExt;
  if (dir.byteLength === 0) return base;
  return dir === root ? dir + base : dir + "/" + base;
}

interface __NtscPathModule {
  sep: string;
  delimiter: string;
  resolve: (...paths: unknown[]) => string;
  normalize: (path: unknown) => string;
  isAbsolute: (path: unknown) => boolean;
  join: (...paths: unknown[]) => string;
  relative: (from: unknown, to: unknown) => string;
  toNamespacedPath: (path: unknown) => unknown;
  dirname: (path: unknown) => string;
  basename: (path: unknown, suffix?: unknown) => string;
  extname: (path: unknown) => string;
  parse: (path: unknown) => __NtscPathParsed;
  format: (pathObject: unknown) => string;
  posix: __NtscPathModule | null;
}

const __ntsc_path: __NtscPathModule = {
  sep: "/",
  delimiter: ":",
  resolve: __ntsc_path_resolve,
  normalize: __ntsc_path_normalize,
  isAbsolute: __ntsc_path_is_absolute,
  join: __ntsc_path_join,
  relative: __ntsc_path_relative,
  toNamespacedPath: __ntsc_path_to_namespaced_path,
  dirname: __ntsc_path_dirname,
  basename: __ntsc_path_basename,
  extname: __ntsc_path_extname,
  parse: __ntsc_path_parse,
  format: __ntsc_path_format,
  posix: null,
};
__ntsc_path.posix = __ntsc_path;

const __ntsc_path_sep = "/";
const __ntsc_path_delimiter = ":";

export {
  __ntsc_path_sep as sep,
  __ntsc_path_delimiter as delimiter,
  __ntsc_path_resolve as resolve,
  __ntsc_path_normalize as normalize,
  __ntsc_path_is_absolute as isAbsolute,
  __ntsc_path_join as join,
  __ntsc_path_relative as relative,
  __ntsc_path_to_namespaced_path as toNamespacedPath,
  __ntsc_path_dirname as dirname,
  __ntsc_path_basename as basename,
  __ntsc_path_extname as extname,
  __ntsc_path_parse as parse,
  __ntsc_path_format as format,
  __ntsc_path as posix,
};
export default __ntsc_path;
