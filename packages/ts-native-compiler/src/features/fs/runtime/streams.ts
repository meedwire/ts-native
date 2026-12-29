/**
 * fs.ReadStream and fs.WriteStream. A file of their own: they bring native:stream along (the base classes, pipeline,
 * the events), which a program that only opens, reads and writes does not need.
 */
import { __ntsc_stream_Readable, __ntsc_stream_Writable } from "native:stream";
import { __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_process_set_immediate } from "native:process";
import {
  __NTSC_FS_O_CREAT, __NTSC_FS_O_RDONLY, __NTSC_FS_O_TRUNC, __NTSC_FS_O_WRONLY, __ntsc_fs_os_close, __ntsc_fs_os_open, __ntsc_fs_os_read,
  __ntsc_fs_os_read_result,
} from "./fs-os.ts";
import {
  __NTSC_FS_READ_CHUNK, __ntsc_fs_encoding, __ntsc_fs_error, __ntsc_fs_flags, __ntsc_fs_mode, __ntsc_fs_option, __ntsc_fs_path,
  __ntsc_fs_write_all,
} from "./index.ts";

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

export {
  __ntsc_fs_ReadStream as ReadStream,
  __ntsc_fs_WriteStream as WriteStream,
  __ntsc_fs_createReadStream as createReadStream,
  __ntsc_fs_createWriteStream as createWriteStream,
  // Raw names for other runtimes (process.stdin over a file).
  __ntsc_fs_ReadStream, __ntsc_fs_WriteStream, __ntsc_fs_createReadStream, __ntsc_fs_createWriteStream,
};
