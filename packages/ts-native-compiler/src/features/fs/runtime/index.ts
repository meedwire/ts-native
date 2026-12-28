/**
 * native:fs runtime: Node's fs in the synchronous calls, the callback forms (the
 * call runs, the callback comes on a later turn of the loop, as libuv's thread
 * pool delivers it; `readFile` reads a big file in a thread) and ReadStream/WriteStream. Woven only when a source
 * imports native:fs. The system calls live in `fs-os.<platform>.ts`.
 *
 * Paths and file contents are byte strings (the ts-native string contract).
 * Top-level names carry the __ntsc_fs_ prefix: runtime names are global.
 */
import { __ntsc_stream_Readable, __ntsc_stream_Writable } from "native:stream";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_process_set_immediate } from "native:process";
import { __ntsc_array_push_native, __ntsc_json_plain_get_property_api, __ntsc_string_data_address_native } from "native:ts";
import { mem } from "native:mem";
import type { Date } from "native:date";
import {
  __NTSC_FS_EEXIST,
  __NTSC_FS_EISDIR,
  __NTSC_FS_ENOENT,
  __NTSC_FS_ENOTDIR,
  __NTSC_FS_O_APPEND,
  __NTSC_FS_O_CLOEXEC,
  __NTSC_FS_O_CREAT,
  __NTSC_FS_O_EXCL,
  __NTSC_FS_O_RDONLY,
  __NTSC_FS_O_RDWR,
  __NTSC_FS_O_SYNC,
  __NTSC_FS_O_TRUNC,
  __NTSC_FS_O_WRONLY,
  __ntsc_fs_os_chmod,
  __ntsc_fs_os_close,
  __ntsc_fs_os_dir_error,
  __ntsc_fs_os_errno_code,
  __ntsc_fs_os_fsync,
  __ntsc_fs_os_ftruncate,
  __ntsc_fs_os_mkdir,
  __ntsc_fs_os_open,
  __ntsc_fs_os_read,
  __ntsc_fs_os_read_result,
  __ntsc_fs_os_readdir,
  __ntsc_fs_os_rename,
  __ntsc_fs_os_rmdir,
  __ntsc_fs_os_stat,
  __ntsc_fs_os_unlink,
  __ntsc_fs_os_write,
} from "./fs-os.ts";
import { __ntsc_errors_received } from "native:errors";

type __NtscFsCallback = (...args: unknown[]) => void;

const __NTSC_FS_S_IFMT = 61440;
const __NTSC_FS_S_IFREG = 32768;
const __NTSC_FS_S_IFDIR = 16384;
const __NTSC_FS_S_IFLNK = 40960;
const __NTSC_FS_S_IFIFO = 4096;
const __NTSC_FS_S_IFSOCK = 49152;
const __NTSC_FS_S_IFCHR = 8192;
const __NTSC_FS_S_IFBLK = 24576;
const __NTSC_FS_READ_CHUNK = 65536;

// --- errors ------------------------------------------------------------------------

function __ntsc_fs_set(target: unknown, name: string, value: unknown): void {
  (target as Record<string, unknown>)[name] = value;
}

/** libuv's uv_strerror for the codes fs reports. */
function __ntsc_fs_code_text(code: string): string {
  if (code === "ENOENT") return "no such file or directory";
  if (code === "EEXIST") return "file already exists";
  if (code === "ENOTDIR") return "not a directory";
  if (code === "EISDIR") return "illegal operation on a directory";
  if (code === "EACCES") return "permission denied";
  if (code === "EPERM") return "operation not permitted";
  if (code === "ENOTEMPTY") return "directory not empty";
  if (code === "EBADF") return "bad file descriptor";
  if (code === "EMFILE") return "too many open files";
  if (code === "ENFILE") return "file table overflow";
  if (code === "EINVAL") return "invalid argument";
  if (code === "ELOOP") return "too many symbolic links encountered";
  if (code === "ENAMETOOLONG") return "name too long";
  if (code === "EXDEV") return "cross-device link not permitted";
  if (code === "EBUSY") return "resource busy or locked";
  if (code === "ENOSPC") return "no space left on device";
  if (code === "EROFS") return "read-only file system";
  if (code === "EFBIG") return "file too large";
  if (code === "ENOMEM") return "not enough memory";
  return "i/o error";
}

/** Node's uvException: `CODE: text, syscall 'path' -> 'dest'`, with errno (negative), code, syscall, path, dest. */
function __ntsc_fs_error(result: number, syscall: string, path: string | undefined, dest: string | undefined): Error {
  const code = __ntsc_fs_os_errno_code(-result);
  let message = code + ": " + __ntsc_fs_code_text(code) + ", " + syscall;
  if (path !== undefined) message += " '" + path + "'";
  if (dest !== undefined) message += " -> '" + dest + "'";
  const error = new Error(message);
  __ntsc_fs_set(error, "errno", result);
  __ntsc_fs_set(error, "code", code);
  __ntsc_fs_set(error, "syscall", syscall);
  if (path !== undefined) __ntsc_fs_set(error, "path", path);
  if (dest !== undefined) __ntsc_fs_set(error, "dest", dest);
  return error;
}

function __ntsc_fs_check(result: number, syscall: string, path: string | undefined): number {
  if (result < 0) throw __ntsc_fs_error(result, syscall, path, undefined);
  return result;
}

function __ntsc_fs_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  __ntsc_fs_set(error, "code", code);
  return error;
}

/** A path argument: a string, or the bytes of a Buffer. */
function __ntsc_fs_path(value: unknown, name: string): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return __ntsc_buffer_byte_string(value);
  throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "The \"" + name + "\" argument must be of type string or an instance of Buffer or URL. Received " + __ntsc_errors_received(value));
}

function __ntsc_fs_fd(value: unknown): number {
  if (typeof value === "number" && value >= 0 && Math.floor(value) === value) return value;
  throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "The \"fd\" argument must be of type number. Received " + __ntsc_errors_received(value));
}

// --- options -------------------------------------------------------------------------

function __ntsc_fs_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

/** The encoding of a string-or-object options argument; null means a Buffer. */
function __ntsc_fs_encoding(options: unknown, fallback: string | null): string | null {
  if (typeof options === "string") return options === "buffer" ? null : options;
  const value = __ntsc_fs_option(options, "encoding");
  if (typeof value === "string") return value === "buffer" ? null : value;
  if (value === null) return null;
  return fallback;
}

/** Node's stringToFlags. */
function __ntsc_fs_flags(value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "number") return value;
  const write = __NTSC_FS_O_TRUNC | __NTSC_FS_O_CREAT | __NTSC_FS_O_WRONLY;
  const append = __NTSC_FS_O_APPEND | __NTSC_FS_O_CREAT | __NTSC_FS_O_WRONLY;
  if (value === "r") return __NTSC_FS_O_RDONLY;
  if (value === "rs" || value === "sr") return __NTSC_FS_O_RDONLY | __NTSC_FS_O_SYNC;
  if (value === "r+") return __NTSC_FS_O_RDWR;
  if (value === "rs+" || value === "sr+") return __NTSC_FS_O_RDWR | __NTSC_FS_O_SYNC;
  if (value === "w") return write;
  if (value === "wx" || value === "xw") return write | __NTSC_FS_O_EXCL;
  if (value === "w+") return __NTSC_FS_O_TRUNC | __NTSC_FS_O_CREAT | __NTSC_FS_O_RDWR;
  if (value === "wx+" || value === "xw+") return __NTSC_FS_O_TRUNC | __NTSC_FS_O_CREAT | __NTSC_FS_O_RDWR | __NTSC_FS_O_EXCL;
  if (value === "a") return append;
  if (value === "ax" || value === "xa") return append | __NTSC_FS_O_EXCL;
  if (value === "as" || value === "sa") return append | __NTSC_FS_O_SYNC;
  if (value === "a+") return __NTSC_FS_O_APPEND | __NTSC_FS_O_CREAT | __NTSC_FS_O_RDWR;
  if (value === "ax+" || value === "xa+") return __NTSC_FS_O_APPEND | __NTSC_FS_O_CREAT | __NTSC_FS_O_RDWR | __NTSC_FS_O_EXCL;
  if (value === "as+" || value === "sa+") return __NTSC_FS_O_APPEND | __NTSC_FS_O_CREAT | __NTSC_FS_O_RDWR | __NTSC_FS_O_SYNC;
  const shown = typeof value === "string" ? "'" + value + "'" : __ntsc_errors_received(value);
  throw __ntsc_fs_type_error("ERR_INVALID_ARG_VALUE", "The argument 'flags' is invalid. Received " + shown);
}

/** A mode: a number, or an octal string ("755"). */
function __ntsc_fs_mode(value: unknown, fallback: number): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    let mode = 0;
    let index = 0;
    while (index < value.byteLength) {
      const digit = value.byteAt(index) - 48;
      if (digit < 0 || digit > 7) break;
      mode = mode * 8 + digit;
      index += 1;
    }
    return mode;
  }
  return fallback;
}

/** Bytes of `data` (string in `encoding`, or a byte view) as a byte string. */
function __ntsc_fs_data_bytes(data: unknown, encoding: string | null): string {
  if (typeof data === "string") return __ntsc_buffer_encode_byte_string(data, encoding === null ? undefined : encoding);
  if (data instanceof Uint8Array) return __ntsc_buffer_byte_string(data);
  throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "The \"data\" argument must be of type string or an instance of Buffer, TypedArray, or DataView. Received " + __ntsc_errors_received(data));
}

/** A byte string as Node returns file contents: a Buffer, or the text in `encoding`. */
function __ntsc_fs_contents(bytes: string, encoding: string | null): unknown {
  const buffer: __ntsc_buffer_Buffer = __ntsc_buffer_from_byte_string(bytes);
  if (encoding === null) return buffer;
  return buffer.toString(encoding);
}

// --- Stats and Dirent --------------------------------------------------------------

// Weak hook: the feature's transform gives it a body (runtime/stats-dates.ts, native:date's
// Date) only when a source reads a Stats date; a program that never does pays nothing for Date.
function __ntsc_fs_hook_date(ms: number): Date {
  throw new Error("Stats dates were not woven into this program: " + ms);
}

class __ntsc_fs_Stats {
  dev: number;
  mode: number;
  nlink: number;
  uid: number;
  gid: number;
  rdev: number;
  blksize: number;
  ino: number;
  size: number;
  blocks: number;
  atimeMs: number;
  mtimeMs: number;
  ctimeMs: number;
  birthtimeMs: number;
  // The Date views of the *Ms numbers, made on first read and kept (Node's are lazy too).
  __ntsc_atime: Date | undefined;
  __ntsc_mtime: Date | undefined;
  __ntsc_ctime: Date | undefined;
  __ntsc_birthtime: Date | undefined;

  constructor(values: number[]) {
    this.dev = values[0]!;
    this.mode = values[1]!;
    this.nlink = values[2]!;
    this.uid = values[3]!;
    this.gid = values[4]!;
    this.rdev = values[5]!;
    this.blksize = values[6]!;
    this.ino = values[7]!;
    this.size = values[8]!;
    this.blocks = values[9]!;
    this.atimeMs = values[10]!;
    this.mtimeMs = values[11]!;
    this.ctimeMs = values[12]!;
    this.birthtimeMs = values[13]!;
    this.__ntsc_atime = undefined;
    this.__ntsc_mtime = undefined;
    this.__ntsc_ctime = undefined;
    this.__ntsc_birthtime = undefined;
  }

  get atime(): Date {
    let date = this.__ntsc_atime;
    if (date === undefined) {
      date = __ntsc_fs_hook_date(Math.round(this.atimeMs));
      this.__ntsc_atime = date;
    }
    return date;
  }

  get mtime(): Date {
    let date = this.__ntsc_mtime;
    if (date === undefined) {
      date = __ntsc_fs_hook_date(Math.round(this.mtimeMs));
      this.__ntsc_mtime = date;
    }
    return date;
  }

  get ctime(): Date {
    let date = this.__ntsc_ctime;
    if (date === undefined) {
      date = __ntsc_fs_hook_date(Math.round(this.ctimeMs));
      this.__ntsc_ctime = date;
    }
    return date;
  }

  get birthtime(): Date {
    let date = this.__ntsc_birthtime;
    if (date === undefined) {
      date = __ntsc_fs_hook_date(Math.round(this.birthtimeMs));
      this.__ntsc_birthtime = date;
    }
    return date;
  }

  isFile(): boolean {
    return (this.mode & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFREG;
  }

  isDirectory(): boolean {
    return (this.mode & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFDIR;
  }

  isSymbolicLink(): boolean {
    return (this.mode & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFLNK;
  }

  isFIFO(): boolean {
    return (this.mode & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFIFO;
  }

  isSocket(): boolean {
    return (this.mode & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFSOCK;
  }

  isCharacterDevice(): boolean {
    return (this.mode & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFCHR;
  }

  isBlockDevice(): boolean {
    return (this.mode & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFBLK;
  }
}

class __ntsc_fs_Dirent {
  name: string;
  parentPath: string;
  path: string;
  __ntsc_type: number;

  constructor(name: string, parentPath: string, type: number) {
    this.name = name;
    this.parentPath = parentPath;
    this.path = parentPath;
    this.__ntsc_type = type;
  }

  isFile(): boolean {
    return this.__ntsc_type === __NTSC_FS_S_IFREG;
  }

  isDirectory(): boolean {
    return this.__ntsc_type === __NTSC_FS_S_IFDIR;
  }

  isSymbolicLink(): boolean {
    return this.__ntsc_type === __NTSC_FS_S_IFLNK;
  }

  isFIFO(): boolean {
    return this.__ntsc_type === __NTSC_FS_S_IFIFO;
  }

  isSocket(): boolean {
    return this.__ntsc_type === __NTSC_FS_S_IFSOCK;
  }

  isCharacterDevice(): boolean {
    return this.__ntsc_type === __NTSC_FS_S_IFCHR;
  }

  isBlockDevice(): boolean {
    return this.__ntsc_type === __NTSC_FS_S_IFBLK;
  }
}

// --- synchronous calls -------------------------------------------------------------

function __ntsc_fs_stat_values(path: string, follow: boolean, fd: number): number[] {
  return __ntsc_fs_os_stat(path, follow, fd);
}

function __ntsc_fs_stat_common(pathArg: unknown, options: unknown, follow: boolean): __ntsc_fs_Stats | undefined {
  const path = __ntsc_fs_path(pathArg, "path");
  const values = __ntsc_fs_stat_values(path, follow, -1);
  if (values.length === 1) {
    const result = values[0]!;
    if (__ntsc_fs_option(options, "throwIfNoEntry") === false && (result === -__NTSC_FS_ENOENT || result === -__NTSC_FS_ENOTDIR)) return undefined;
    throw __ntsc_fs_error(result, follow ? "stat" : "lstat", path, undefined);
  }
  return new __ntsc_fs_Stats(values);
}

function __ntsc_fs_statSync(path: unknown, options?: unknown): __ntsc_fs_Stats | undefined {
  return __ntsc_fs_stat_common(path, options, true);
}

function __ntsc_fs_lstatSync(path: unknown, options?: unknown): __ntsc_fs_Stats | undefined {
  return __ntsc_fs_stat_common(path, options, false);
}

function __ntsc_fs_fstatSync(fdArg: unknown): __ntsc_fs_Stats {
  const fd = __ntsc_fs_fd(fdArg);
  const values = __ntsc_fs_stat_values("", true, fd);
  if (values.length === 1) throw __ntsc_fs_error(values[0]!, "fstat", undefined, undefined);
  return new __ntsc_fs_Stats(values);
}

function __ntsc_fs_existsSync(pathArg: unknown): boolean {
  if (typeof pathArg !== "string" && !(pathArg instanceof Uint8Array)) return false;
  return __ntsc_fs_stat_values(__ntsc_fs_path(pathArg, "path"), true, -1).length > 1;
}

function __ntsc_fs_openSync(pathArg: unknown, flags?: unknown, mode?: unknown): number {
  const path = __ntsc_fs_path(pathArg, "path");
  return __ntsc_fs_check(__ntsc_fs_os_open(path, __ntsc_fs_flags(flags, __NTSC_FS_O_RDONLY), __ntsc_fs_mode(mode, 438)), "open", path);
}

function __ntsc_fs_closeSync(fdArg: unknown): void {
  __ntsc_fs_check(__ntsc_fs_os_close(__ntsc_fs_fd(fdArg)), "close", undefined);
}

function __ntsc_fs_ftruncateSync(fdArg: unknown, length?: unknown): void {
  __ntsc_fs_check(__ntsc_fs_os_ftruncate(__ntsc_fs_fd(fdArg), typeof length === "number" ? length : 0), "ftruncate", undefined);
}

function __ntsc_fs_truncateSync(pathArg: unknown, length?: unknown): void {
  const fd = __ntsc_fs_openSync(pathArg, "r+");
  try {
    __ntsc_fs_ftruncateSync(fd, length);
  } finally {
    __ntsc_fs_os_close(fd);
  }
}

function __ntsc_fs_fsyncSync(fdArg: unknown): void {
  __ntsc_fs_check(__ntsc_fs_os_fsync(__ntsc_fs_fd(fdArg)), "fsync", undefined);
}

/** Everything left in `fd` from `position` (-1: the file offset), as a byte string. */
function __ntsc_fs_read_all(fd: number, sizeHint: number): string {
  let bytes = "";
  let first = true;
  while (true) {
    const chunk = __ntsc_fs_os_read(fd, first && sizeHint > 0 ? sizeHint + 1 : __NTSC_FS_READ_CHUNK, -1);
    const result = __ntsc_fs_os_read_result();
    if (result < 0) throw __ntsc_fs_error(result, "read", undefined, undefined);
    if (result === 0) break;
    bytes = first ? chunk : bytes + chunk;
    first = false;
  }
  return bytes;
}

/** The bytes `fd` says it has; `known`, when the caller already asked. */
function __ntsc_fs_size(fd: number, known: number): number {
  if (known > 0) return known;
  const values = __ntsc_fs_stat_values("", true, fd);
  return values.length > 1 ? values[8]! : 0;
}

function __ntsc_fs_readFileSync(file: unknown, options?: unknown): unknown {
  return __ntsc_fs_read_known(file, options, 0);
}

function __ntsc_fs_read_known(file: unknown, options: unknown, known: number): unknown {
  const encoding = __ntsc_fs_encoding(options, null);
  if (typeof file === "number") return __ntsc_fs_contents(__ntsc_fs_read_all(file, __ntsc_fs_size(__ntsc_fs_fd(file), known)), encoding);
  const path = __ntsc_fs_path(file, "path");
  const fd = __ntsc_fs_check(__ntsc_fs_os_open(path, __ntsc_fs_flags(__ntsc_fs_option(options, "flag"), __NTSC_FS_O_RDONLY), 438), "open", path);
  try {
    return __ntsc_fs_contents(__ntsc_fs_read_all(fd, __ntsc_fs_size(fd, known)), encoding);
  } finally {
    __ntsc_fs_os_close(fd);
  }
}

/** Writes every byte (a short write continues where it stopped). */
function __ntsc_fs_write_all(fd: number, bytes: string, position: number): number {
  let rest = bytes;
  let at = position;
  while (rest.byteLength > 0) {
    const written = __ntsc_fs_os_write(fd, rest, at);
    if (written < 0) throw __ntsc_fs_error(written, "write", undefined, undefined);
    rest = rest.byteSlice(written);
    if (at >= 0) at += written;
  }
  return bytes.byteLength;
}

function __ntsc_fs_write_file(file: unknown, data: unknown, options: unknown, defaultFlags: number): void {
  const encoding = __ntsc_fs_encoding(options, "utf8");
  const bytes = __ntsc_fs_data_bytes(data, encoding);
  if (typeof file === "number") {
    __ntsc_fs_write_all(__ntsc_fs_fd(file), bytes, -1);
    return;
  }
  const path = __ntsc_fs_path(file, "path");
  const flags = __ntsc_fs_flags(__ntsc_fs_option(options, "flag"), defaultFlags);
  const fd = __ntsc_fs_check(__ntsc_fs_os_open(path, flags, __ntsc_fs_mode(__ntsc_fs_option(options, "mode"), 438)), "open", path);
  try {
    __ntsc_fs_write_all(fd, bytes, -1);
  } finally {
    __ntsc_fs_os_close(fd);
  }
}

function __ntsc_fs_writeFileSync(file: unknown, data: unknown, options?: unknown): void {
  __ntsc_fs_write_file(file, data, options, __NTSC_FS_O_TRUNC | __NTSC_FS_O_CREAT | __NTSC_FS_O_WRONLY);
}

function __ntsc_fs_appendFileSync(file: unknown, data: unknown, options?: unknown): void {
  __ntsc_fs_write_file(file, data, options, __NTSC_FS_O_APPEND | __NTSC_FS_O_CREAT | __NTSC_FS_O_WRONLY);
}

/** fs.readSync(fd, buffer, offset?, length?, position?): bytes copied into `buffer`. */
function __ntsc_fs_readSync(fdArg: unknown, buffer: Uint8Array, offsetArg?: unknown, lengthArg?: unknown, positionArg?: unknown): number {
  const fd = __ntsc_fs_fd(fdArg);
  let offset = 0;
  let length = buffer.length;
  let position = -1;
  if (offsetArg !== null && typeof offsetArg === "object") {
    const offsetOption = __ntsc_fs_option(offsetArg, "offset");
    const lengthOption = __ntsc_fs_option(offsetArg, "length");
    const positionOption = __ntsc_fs_option(offsetArg, "position");
    if (typeof offsetOption === "number") offset = offsetOption;
    length = typeof lengthOption === "number" ? lengthOption : buffer.length - offset;
    if (typeof positionOption === "number") position = positionOption;
  } else {
    if (typeof offsetArg === "number") offset = offsetArg;
    length = typeof lengthArg === "number" ? lengthArg : buffer.length - offset;
    if (typeof positionArg === "number") position = positionArg;
  }
  if (length === 0) return 0;
  const bytes = __ntsc_fs_os_read(fd, length, position);
  const result = __ntsc_fs_os_read_result();
  if (result < 0) throw __ntsc_fs_error(result, "read", undefined, undefined);
  // One copy into the view's memory (element by element it was the whole cost of
  // a big read), never past the view: out-of-range bytes were dropped before too.
  const room = buffer.length - offset;
  const count = offset < 0 || room <= 0 ? 0 : result < room ? result : room;
  if (count > 0) {
    mem.copy((buffer as unknown as { __ntsc_address: number }).__ntsc_address + offset, __ntsc_string_data_address_native(bytes), count);
  }
  return result;
}

/** fs.writeSync(fd, buffer, offset?, length?, position?) or (fd, string, position?, encoding?). */
function __ntsc_fs_writeSync(fdArg: unknown, data: unknown, offsetArg?: unknown, lengthArg?: unknown, positionArg?: unknown): number {
  const fd = __ntsc_fs_fd(fdArg);
  if (typeof data === "string") {
    const position = typeof offsetArg === "number" ? offsetArg : -1;
    const encoding = typeof lengthArg === "string" ? lengthArg : "utf8";
    return __ntsc_fs_write_all(fd, __ntsc_fs_data_bytes(data, encoding), position);
  }
  const bytes = __ntsc_fs_data_bytes(data, null);
  const offset = typeof offsetArg === "number" ? offsetArg : 0;
  const length = typeof lengthArg === "number" ? lengthArg : bytes.byteLength - offset;
  const position = typeof positionArg === "number" ? positionArg : -1;
  const written = __ntsc_fs_os_write(fd, bytes.byteSlice(offset, offset + length), position);
  if (written < 0) throw __ntsc_fs_error(written, "write", undefined, undefined);
  return written;
}

/** The parent directory of `path` ("/" stays "/", "a" becomes "."). */
function __ntsc_fs_parent(path: string): string {
  let end = path.byteLength;
  while (end > 1 && path.byteAt(end - 1) === 47) end -= 1;
  let at = end - 1;
  while (at >= 0 && path.byteAt(at) !== 47) at -= 1;
  if (at < 0) return ".";
  while (at > 0 && path.byteAt(at - 1) === 47) at -= 1;
  return at === 0 ? "/" : path.byteSlice(0, at);
}

function __ntsc_fs_is_directory(path: string): boolean {
  const values = __ntsc_fs_stat_values(path, true, -1);
  return values.length > 1 && (values[1]! & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFDIR;
}

/** Node's MKDirpSync: the first directory it created, undefined when all existed. */
function __ntsc_fs_mkdirp(path: string, mode: number): string | undefined {
  const result = __ntsc_fs_os_mkdir(path, mode);
  if (result >= 0) return path;
  if (result === -__NTSC_FS_EEXIST || result === -__NTSC_FS_EISDIR) {
    if (__ntsc_fs_is_directory(path)) return undefined;
    throw __ntsc_fs_error(-__NTSC_FS_EEXIST, "mkdir", path, undefined);
  }
  if (result !== -__NTSC_FS_ENOENT) throw __ntsc_fs_error(result, "mkdir", path, undefined);
  const parent = __ntsc_fs_parent(path);
  if (parent === path) throw __ntsc_fs_error(result, "mkdir", path, undefined);
  const first = __ntsc_fs_mkdirp(parent, mode);
  const again = __ntsc_fs_os_mkdir(path, mode);
  if (again < 0 && !((again === -__NTSC_FS_EEXIST || again === -__NTSC_FS_EISDIR) && __ntsc_fs_is_directory(path))) {
    throw __ntsc_fs_error(again, "mkdir", path, undefined);
  }
  return first !== undefined ? first : path;
}

function __ntsc_fs_mkdirSync(pathArg: unknown, options?: unknown): string | undefined {
  const path = __ntsc_fs_path(pathArg, "path");
  const mode = typeof options === "number" || typeof options === "string" ? __ntsc_fs_mode(options, 511) : __ntsc_fs_mode(__ntsc_fs_option(options, "mode"), 511);
  if (__ntsc_fs_option(options, "recursive") === true) return __ntsc_fs_mkdirp(path, mode);
  __ntsc_fs_check(__ntsc_fs_os_mkdir(path, mode), "mkdir", path);
  return undefined;
}

/** strcmp order, as libuv's scandir sorts the entries. */
function __ntsc_fs_byte_less(a: string, b: string): boolean {
  const length = a.byteLength < b.byteLength ? a.byteLength : b.byteLength;
  let index = 0;
  while (index < length) {
    const left = a.byteAt(index);
    const right = b.byteAt(index);
    if (left !== right) return left < right;
    index += 1;
  }
  return a.byteLength < b.byteLength;
}

function __ntsc_fs_sorted_names(path: string): string[] {
  const names = __ntsc_fs_os_readdir(path);
  const error = __ntsc_fs_os_dir_error();
  if (error < 0) throw __ntsc_fs_error(error, "scandir", path, undefined);
  let index = 1;
  while (index < names.length) {
    const name = names[index]!;
    let at = index - 1;
    while (at >= 0 && __ntsc_fs_byte_less(name, names[at]!)) {
      names[at + 1] = names[at]!;
      at -= 1;
    }
    names[at + 1] = name;
    index += 1;
  }
  return names;
}

function __ntsc_fs_readdirSync(pathArg: unknown, options?: unknown): unknown[] {
  const path = __ntsc_fs_path(pathArg, "path");
  const names = __ntsc_fs_sorted_names(path);
  const out: unknown[] = [];
  const withFileTypes = __ntsc_fs_option(options, "withFileTypes") === true;
  const encoding = __ntsc_fs_encoding(options, "utf8");
  let index = 0;
  while (index < names.length) {
    const name = names[index]!;
    if (withFileTypes) {
      const values = __ntsc_fs_stat_values(path + "/" + name, false, -1);
      const type = values.length > 1 ? values[1]! & __NTSC_FS_S_IFMT : 0;
      __ntsc_array_push_native(out, new __ntsc_fs_Dirent(name, path, type));
    } else {
      __ntsc_array_push_native(out, encoding === "utf8" || encoding === "utf-8" ? name : __ntsc_fs_contents(name, encoding));
    }
    index += 1;
  }
  return out;
}

/** Node's chmod: `mode` is a number or an octal string; anything else is ERR_INVALID_ARG_TYPE. */
function __ntsc_fs_chmodSync(pathArg: unknown, modeArg: unknown): void {
  const path = __ntsc_fs_path(pathArg, "path");
  if (typeof modeArg !== "number" && typeof modeArg !== "string") {
    throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "The \"mode\" argument must be of type number. Received " + __ntsc_errors_received(modeArg));
  }
  __ntsc_fs_check(__ntsc_fs_os_chmod(path, __ntsc_fs_mode(modeArg, 0)), "chmod", path);
}

function __ntsc_fs_unlinkSync(pathArg: unknown): void {
  const path = __ntsc_fs_path(pathArg, "path");
  __ntsc_fs_check(__ntsc_fs_os_unlink(path), "unlink", path);
}

function __ntsc_fs_rmdirSync(pathArg: unknown, options?: unknown): void {
  const path = __ntsc_fs_path(pathArg, "path");
  if (__ntsc_fs_option(options, "recursive") === true) {
    __ntsc_fs_remove_tree(path);
    return;
  }
  __ntsc_fs_check(__ntsc_fs_os_rmdir(path), "rmdir", path);
}

function __ntsc_fs_renameSync(fromArg: unknown, toArg: unknown): void {
  const from = __ntsc_fs_path(fromArg, "oldPath");
  const to = __ntsc_fs_path(toArg, "newPath");
  const result = __ntsc_fs_os_rename(from, to);
  if (result < 0) throw __ntsc_fs_error(result, "rename", from, to);
}

/** A directory and everything under it (symbolic links are removed, not followed). */
function __ntsc_fs_remove_tree(path: string): void {
  const values = __ntsc_fs_stat_values(path, false, -1);
  if (values.length === 1) throw __ntsc_fs_error(values[0]!, "lstat", path, undefined);
  if ((values[1]! & __NTSC_FS_S_IFMT) !== __NTSC_FS_S_IFDIR) {
    __ntsc_fs_check(__ntsc_fs_os_unlink(path), "unlink", path);
    return;
  }
  const names = __ntsc_fs_sorted_names(path);
  let index = 0;
  while (index < names.length) {
    __ntsc_fs_remove_tree(path + "/" + names[index]!);
    index += 1;
  }
  __ntsc_fs_check(__ntsc_fs_os_rmdir(path), "rmdir", path);
}

/** Node's rmSync: lstat first (ENOENT is fine with `force`); a directory needs `recursive`. */
function __ntsc_fs_rmSync(pathArg: unknown, options?: unknown): void {
  const path = __ntsc_fs_path(pathArg, "path");
  const force = __ntsc_fs_option(options, "force") === true;
  const values = __ntsc_fs_stat_values(path, false, -1);
  if (values.length === 1) {
    if (force && values[0] === -__NTSC_FS_ENOENT) return;
    throw __ntsc_fs_error(values[0]!, "lstat", path, undefined);
  }
  if ((values[1]! & __NTSC_FS_S_IFMT) === __NTSC_FS_S_IFDIR) {
    if (__ntsc_fs_option(options, "recursive") !== true) {
      const error = new Error("Path is a directory: rm returned EISDIR (is a directory) " + path);
      __ntsc_fs_set(error, "name", "SystemError");
      __ntsc_fs_set(error, "code", "ERR_FS_EISDIR");
      __ntsc_fs_set(error, "errno", __NTSC_FS_EISDIR);
      __ntsc_fs_set(error, "syscall", "rm");
      __ntsc_fs_set(error, "path", path);
      throw error;
    }
    __ntsc_fs_remove_tree(path);
    return;
  }
  __ntsc_fs_check(__ntsc_fs_os_unlink(path), "rm", path);
}

// --- callback forms ------------------------------------------------------------------

/** The callback is the last function argument; the call runs now, the callback on a later turn. */
function __ntsc_fs_callback_of(args: unknown[]): __NtscFsCallback {
  const last = args.length > 0 ? args[args.length - 1] : undefined;
  if (typeof last !== "function") {
    throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "The \"cb\" argument must be of type function. Received " + __ntsc_errors_received(last));
  }
  return last as __NtscFsCallback;
}

function __ntsc_fs_deliver(callback: __NtscFsCallback, error: unknown, value: unknown, hasValue: boolean): void {
  __ntsc_process_set_immediate((): void => {
    if (error !== null) callback(error);
    else if (hasValue) callback(null, value);
    else callback(null);
  }, []);
}

/** Argument `index` unless it is the callback. */
function __ntsc_fs_arg(args: unknown[], index: number): unknown {
  return index < args.length - 1 ? args[index] : undefined;
}

// Weak hook, as __ntsc_fs_hook_date: runtime/read-file.ts, which reads in a thread, when a source says `readFile`.
// Gives -1 when it does; else the caller reads it here, and this is the size, or 0 when it is not known.
function __ntsc_fs_hook_read_file(_path: string, _fd: number, _flags: number, _end: (failed: number, opened: boolean, data: __ntsc_buffer_Buffer) => void): number {
  return 0;
}

function __ntsc_fs_readFile(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  // A wrong argument throws here, as in Node; what the system says goes to the callback.
  const file = args[0], options = __ntsc_fs_arg(args, 1), encoding = __ntsc_fs_encoding(options, null);
  const fd = typeof file === "number" ? __ntsc_fs_fd(file) : -1, path = typeof file === "number" ? "" : __ntsc_fs_path(file, "path");
  const flags = __ntsc_fs_flags(__ntsc_fs_option(options, "flag"), __NTSC_FS_O_RDONLY);
  let value: unknown = undefined;
  try {
    const known = __ntsc_fs_hook_read_file(path, fd, flags + __NTSC_FS_O_CLOEXEC, (failed, opened, data) => {
      if (failed !== 0) callback(__ntsc_fs_error(failed, opened ? "read" : "open", opened ? undefined : path, undefined));
      else callback(null, encoding === null ? data : data.toString(encoding));
    });
    if (known < 0) return;
    value = __ntsc_fs_read_known(file, options, known);
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, value, true);
}

function __ntsc_fs_writeFile(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  try {
    __ntsc_fs_writeFileSync(args[0], args[1], __ntsc_fs_arg(args, 2));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, undefined, false);
}

function __ntsc_fs_appendFile(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  try {
    __ntsc_fs_appendFileSync(args[0], args[1], __ntsc_fs_arg(args, 2));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, undefined, false);
}

function __ntsc_fs_stat(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  let value: unknown = undefined;
  try {
    value = __ntsc_fs_statSync(args[0], __ntsc_fs_arg(args, 1));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, value, true);
}

function __ntsc_fs_lstat(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  let value: unknown = undefined;
  try {
    value = __ntsc_fs_lstatSync(args[0], __ntsc_fs_arg(args, 1));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, value, true);
}

function __ntsc_fs_fstat(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  let value: unknown = undefined;
  try {
    value = __ntsc_fs_fstatSync(args[0]);
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, value, true);
}

function __ntsc_fs_mkdir(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  let value: unknown = undefined;
  try {
    value = __ntsc_fs_mkdirSync(args[0], __ntsc_fs_arg(args, 1));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  // Node's callback gets the first created path only with `recursive`.
  __ntsc_fs_deliver(callback, null, value, __ntsc_fs_option(__ntsc_fs_arg(args, 1), "recursive") === true);
}

function __ntsc_fs_readdir(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  let value: unknown = undefined;
  try {
    value = __ntsc_fs_readdirSync(args[0], __ntsc_fs_arg(args, 1));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, value, true);
}

function __ntsc_fs_chmod(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  try {
    __ntsc_fs_chmodSync(args[0], args[1]);
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, undefined, false);
}

function __ntsc_fs_unlink(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  try {
    __ntsc_fs_unlinkSync(args[0]);
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, undefined, false);
}

function __ntsc_fs_rmdir(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  try {
    __ntsc_fs_rmdirSync(args[0], __ntsc_fs_arg(args, 1));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, undefined, false);
}

function __ntsc_fs_rm(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  try {
    __ntsc_fs_rmSync(args[0], __ntsc_fs_arg(args, 1));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, undefined, false);
}

function __ntsc_fs_rename(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  try {
    __ntsc_fs_renameSync(args[0], args[1]);
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, undefined, false);
}

function __ntsc_fs_open(...args: unknown[]): void {
  const callback = __ntsc_fs_callback_of(args);
  let value: unknown = undefined;
  try {
    value = __ntsc_fs_openSync(args[0], __ntsc_fs_arg(args, 1), __ntsc_fs_arg(args, 2));
  } catch (error) {
    __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  __ntsc_fs_deliver(callback, null, value, true);
}

function __ntsc_fs_close(...args: unknown[]): void {
  const callback = args.length > 1 && typeof args[args.length - 1] === "function" ? __ntsc_fs_callback_of(args) : null;
  try {
    __ntsc_fs_closeSync(args[0]);
  } catch (error) {
    if (callback !== null) __ntsc_fs_deliver(callback, error, undefined, false);
    return;
  }
  if (callback !== null) __ntsc_fs_deliver(callback, null, undefined, false);
}

// --- streams ---------------------------------------------------------------------------

function __ntsc_fs_stream_number(options: unknown, key: string): number {
  const value = __ntsc_fs_option(options, key);
  return typeof value === "number" ? value : -1;
}

/** The highWaterMark option, or `fallback`. */
function __ntsc_fs_stream_hwm(options: unknown, fallback: number): number {
  const value = __ntsc_fs_stream_number(options, "highWaterMark");
  return value >= 0 ? value : fallback;
}

/** fs.ReadStream: opens on a later turn ('open', 'ready'), reads `highWaterMark` bytes at a time from `start` to `end` (inclusive). */
class __ntsc_fs_ReadStream extends __ntsc_stream_Readable {
  path: string;
  fd: number | null;
  flags: number;
  mode: number;
  start: number | undefined;
  end: number;
  bytesRead: number;
  pending: boolean;
  autoClose: boolean;
  __ntsc_position: number;

  constructor(pathArg: unknown, options?: unknown) {
    super({ highWaterMark: __ntsc_fs_stream_hwm(options, __NTSC_FS_READ_CHUNK) });
    const encoding = __ntsc_fs_encoding(options, null);
    if (encoding !== null) this.setEncoding(encoding);
    const fdOption = __ntsc_fs_option(options, "fd");
    this.path = fdOption === undefined || fdOption === null ? __ntsc_fs_path(pathArg, "path") : "";
    this.fd = typeof fdOption === "number" ? fdOption : null;
    this.flags = __ntsc_fs_flags(__ntsc_fs_option(options, "flags"), __NTSC_FS_O_RDONLY);
    this.mode = __ntsc_fs_mode(__ntsc_fs_option(options, "mode"), 438);
    const start = __ntsc_fs_stream_number(options, "start");
    this.start = start >= 0 ? start : undefined;
    const end = __ntsc_fs_stream_number(options, "end");
    this.end = end >= 0 ? end : Infinity;
    this.bytesRead = 0;
    this.pending = this.fd === null;
    this.autoClose = __ntsc_fs_option(options, "autoClose") !== false;
    this.__ntsc_position = start >= 0 ? start : -1;
    if (this.fd === null) {
      __ntsc_process_set_immediate((): void => { this.__ntsc_open(); }, []);
    }
  }

  __ntsc_open(): void {
    if (this.destroyed) return;
    const fd = __ntsc_fs_os_open(this.path, this.flags, this.mode);
    if (fd < 0) {
      this.destroy(__ntsc_fs_error(fd, "open", this.path, undefined));
      return;
    }
    this.fd = fd;
    this.pending = false;
    this.emit("open", fd);
    this.emit("ready");
  }

  _read(size: number): void {
    if (this.fd === null) {
      this.once("open", (): void => { this._read(size); });
      return;
    }
    const fd = this.fd;
    let want = size;
    if (this.end !== Infinity) {
      const from = this.__ntsc_position >= 0 ? this.__ntsc_position : this.bytesRead;
      const left = this.end - from + 1;
      if (left < want) want = left;
    }
    __ntsc_process_set_immediate((): void => {
      if (this.destroyed) return;
      if (want <= 0) {
        this.push(null);
        return;
      }
      const bytes = __ntsc_fs_os_read(fd, want, this.__ntsc_position);
      const result = __ntsc_fs_os_read_result();
      if (result < 0) {
        this.destroy(__ntsc_fs_error(result, "read", undefined, undefined));
        return;
      }
      if (result === 0) {
        this.push(null);
        return;
      }
      if (this.__ntsc_position >= 0) this.__ntsc_position += result;
      this.bytesRead += result;
      this.push(__ntsc_buffer_from_byte_string(bytes));
    }, []);
  }

  _destroy(error: unknown, callback: (error?: unknown) => void): void {
    const fd = this.fd;
    if (fd !== null && this.autoClose) {
      this.fd = null;
      __ntsc_process_set_immediate((): void => {
        __ntsc_fs_os_close(fd);
        callback(error);
      }, []);
      return;
    }
    callback(error);
  }

  close(callback?: (error?: unknown) => void): void {
    if (callback !== undefined) this.once("close", (): void => { callback(); });
    this.destroy();
  }
}

/** fs.WriteStream: opens on a later turn ('open', 'ready'); writes are queued until then. */
class __ntsc_fs_WriteStream extends __ntsc_stream_Writable {
  path: string;
  fd: number | null;
  flags: number;
  mode: number;
  start: number | undefined;
  bytesWritten: number;
  pending: boolean;
  autoClose: boolean;
  __ntsc_position: number;

  constructor(pathArg: unknown, options?: unknown) {
    // Node's WriteStream default is 16 KiB, the Writable default.
    super({ highWaterMark: __ntsc_fs_stream_hwm(options, 16384) });
    const encoding = __ntsc_fs_encoding(options, null);
    if (encoding !== null) this.setDefaultEncoding(encoding);
    const fdOption = __ntsc_fs_option(options, "fd");
    this.path = fdOption === undefined || fdOption === null ? __ntsc_fs_path(pathArg, "path") : "";
    this.fd = typeof fdOption === "number" ? fdOption : null;
    this.flags = __ntsc_fs_flags(__ntsc_fs_option(options, "flags"), __NTSC_FS_O_TRUNC | __NTSC_FS_O_CREAT | __NTSC_FS_O_WRONLY);
    this.mode = __ntsc_fs_mode(__ntsc_fs_option(options, "mode"), 438);
    const start = __ntsc_fs_stream_number(options, "start");
    this.start = start >= 0 ? start : undefined;
    this.bytesWritten = 0;
    this.pending = this.fd === null;
    this.autoClose = __ntsc_fs_option(options, "autoClose") !== false;
    this.__ntsc_position = start >= 0 ? start : -1;
    if (this.fd === null) {
      __ntsc_process_set_immediate((): void => { this.__ntsc_open(); }, []);
    }
  }

  __ntsc_open(): void {
    if (this.destroyed) return;
    const fd = __ntsc_fs_os_open(this.path, this.flags, this.mode);
    if (fd < 0) {
      this.destroy(__ntsc_fs_error(fd, "open", this.path, undefined));
      return;
    }
    this.fd = fd;
    this.pending = false;
    this.emit("open", fd);
    this.emit("ready");
  }

  _write(chunk: unknown, encoding: string, callback: (error?: unknown) => void): void {
    if (this.fd === null) {
      this.once("open", (): void => { this._write(chunk, encoding, callback); });
      return;
    }
    const fd = this.fd;
    const bytes: string = typeof chunk === "string"
      ? __ntsc_buffer_encode_byte_string(chunk, encoding === "buffer" ? undefined : encoding)
      : __ntsc_buffer_byte_string(chunk as Uint8Array);
    __ntsc_process_set_immediate((): void => {
      let failure: unknown = undefined;
      try {
        __ntsc_fs_write_all(fd, bytes, this.__ntsc_position);
        if (this.__ntsc_position >= 0) this.__ntsc_position += bytes.byteLength;
        this.bytesWritten += bytes.byteLength;
      } catch (error) {
        failure = error;
      }
      if (failure !== undefined) callback(failure);
      else callback();
    }, []);
  }

  _destroy(error: unknown, callback: (error?: unknown) => void): void {
    const fd = this.fd;
    if (fd !== null && this.autoClose) {
      this.fd = null;
      __ntsc_process_set_immediate((): void => {
        __ntsc_fs_os_close(fd);
        callback(error);
      }, []);
      return;
    }
    callback(error);
  }

  close(callback?: (error?: unknown) => void): void {
    if (callback !== undefined) this.once("close", (): void => { callback(); });
    if (this.writableFinished || this.destroyed) this.destroy();
    else this.end();
  }
}

function __ntsc_fs_createReadStream(path: unknown, options?: unknown): __ntsc_fs_ReadStream {
  return new __ntsc_fs_ReadStream(path, typeof options === "string" ? { encoding: options } : options);
}

function __ntsc_fs_createWriteStream(path: unknown, options?: unknown): __ntsc_fs_WriteStream {
  return new __ntsc_fs_WriteStream(path, typeof options === "string" ? { encoding: options } : options);
}

const __ntsc_fs_constants = {
  F_OK: 0,
  R_OK: 4,
  W_OK: 2,
  X_OK: 1,
  O_RDONLY: __NTSC_FS_O_RDONLY,
  O_WRONLY: __NTSC_FS_O_WRONLY,
  O_RDWR: __NTSC_FS_O_RDWR,
  O_CREAT: __NTSC_FS_O_CREAT,
  O_EXCL: __NTSC_FS_O_EXCL,
  O_TRUNC: __NTSC_FS_O_TRUNC,
  O_APPEND: __NTSC_FS_O_APPEND,
  O_SYNC: __NTSC_FS_O_SYNC,
  S_IFMT: __NTSC_FS_S_IFMT,
  S_IFREG: __NTSC_FS_S_IFREG,
  S_IFDIR: __NTSC_FS_S_IFDIR,
  S_IFLNK: __NTSC_FS_S_IFLNK,
  // POSIX permission bits: the same values on Darwin and Linux (measured with a C probe on both).
  S_IRWXU: 448,
  S_IRUSR: 256,
  S_IWUSR: 128,
  S_IXUSR: 64,
  S_IRWXG: 56,
  S_IRGRP: 32,
  S_IWGRP: 16,
  S_IXGRP: 8,
  S_IRWXO: 7,
  S_IROTH: 4,
  S_IWOTH: 2,
  S_IXOTH: 1,
};

const __ntsc_fs = {
  constants: __ntsc_fs_constants,
  Stats: __ntsc_fs_Stats,
  Dirent: __ntsc_fs_Dirent,
  ReadStream: __ntsc_fs_ReadStream,
  WriteStream: __ntsc_fs_WriteStream,
  createReadStream: __ntsc_fs_createReadStream,
  createWriteStream: __ntsc_fs_createWriteStream,
  existsSync: __ntsc_fs_existsSync,
  statSync: __ntsc_fs_statSync,
  lstatSync: __ntsc_fs_lstatSync,
  fstatSync: __ntsc_fs_fstatSync,
  openSync: __ntsc_fs_openSync,
  closeSync: __ntsc_fs_closeSync,
  readSync: __ntsc_fs_readSync,
  writeSync: __ntsc_fs_writeSync,
  ftruncateSync: __ntsc_fs_ftruncateSync,
  truncateSync: __ntsc_fs_truncateSync,
  fsyncSync: __ntsc_fs_fsyncSync,
  readFileSync: __ntsc_fs_readFileSync,
  writeFileSync: __ntsc_fs_writeFileSync,
  appendFileSync: __ntsc_fs_appendFileSync,
  mkdirSync: __ntsc_fs_mkdirSync,
  readdirSync: __ntsc_fs_readdirSync,
  chmodSync: __ntsc_fs_chmodSync,
  unlinkSync: __ntsc_fs_unlinkSync,
  rmdirSync: __ntsc_fs_rmdirSync,
  rmSync: __ntsc_fs_rmSync,
  renameSync: __ntsc_fs_renameSync,
  readFile: __ntsc_fs_readFile,
  writeFile: __ntsc_fs_writeFile,
  appendFile: __ntsc_fs_appendFile,
  stat: __ntsc_fs_stat,
  lstat: __ntsc_fs_lstat,
  fstat: __ntsc_fs_fstat,
  mkdir: __ntsc_fs_mkdir,
  readdir: __ntsc_fs_readdir,
  chmod: __ntsc_fs_chmod,
  unlink: __ntsc_fs_unlink,
  rmdir: __ntsc_fs_rmdir,
  rm: __ntsc_fs_rm,
  rename: __ntsc_fs_rename,
  open: __ntsc_fs_open,
  close: __ntsc_fs_close,
};

export {
  __ntsc_fs_constants as constants,
  __ntsc_fs_Stats as Stats,
  __ntsc_fs_Dirent as Dirent,
  __ntsc_fs_ReadStream as ReadStream,
  __ntsc_fs_WriteStream as WriteStream,
  __ntsc_fs_createReadStream as createReadStream,
  __ntsc_fs_createWriteStream as createWriteStream,
  __ntsc_fs_existsSync as existsSync,
  __ntsc_fs_statSync as statSync,
  __ntsc_fs_lstatSync as lstatSync,
  __ntsc_fs_fstatSync as fstatSync,
  __ntsc_fs_openSync as openSync,
  __ntsc_fs_closeSync as closeSync,
  __ntsc_fs_readSync as readSync,
  __ntsc_fs_writeSync as writeSync,
  __ntsc_fs_ftruncateSync as ftruncateSync,
  __ntsc_fs_truncateSync as truncateSync,
  __ntsc_fs_fsyncSync as fsyncSync,
  __ntsc_fs_readFileSync as readFileSync,
  __ntsc_fs_writeFileSync as writeFileSync,
  __ntsc_fs_appendFileSync as appendFileSync,
  __ntsc_fs_mkdirSync as mkdirSync,
  __ntsc_fs_readdirSync as readdirSync,
  __ntsc_fs_chmodSync as chmodSync,
  __ntsc_fs_unlinkSync as unlinkSync,
  __ntsc_fs_rmdirSync as rmdirSync,
  __ntsc_fs_rmSync as rmSync,
  __ntsc_fs_renameSync as renameSync,
  __ntsc_fs_readFile as readFile,
  __ntsc_fs_writeFile as writeFile,
  __ntsc_fs_appendFile as appendFile,
  __ntsc_fs_stat as stat,
  __ntsc_fs_lstat as lstat,
  __ntsc_fs_fstat as fstat,
  __ntsc_fs_mkdir as mkdir,
  __ntsc_fs_readdir as readdir,
  __ntsc_fs_chmod as chmod,
  __ntsc_fs_unlink as unlink,
  __ntsc_fs_rmdir as rmdir,
  __ntsc_fs_rm as rm,
  __ntsc_fs_rename as rename,
  __ntsc_fs_open as open,
  __ntsc_fs_close as close,
  // Raw names for other runtimes (native:tls reads NODE_EXTRA_CA_CERTS; process.stdin over a file).
  __ntsc_fs_readFileSync,
  __ntsc_fs_ReadStream,
};
export default __ntsc_fs;
