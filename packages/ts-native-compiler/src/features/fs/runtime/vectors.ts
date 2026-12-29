/** fs.readv and fs.writev: many buffers in one call to the system. */
import { __ntsc_buffer_byte_string } from "native:buffer";
import { __ntsc_buffer_bytes_address } from "../../buffer/runtime/address.ts";
import { __ntsc_errors_received } from "native:errors";
import { mem } from "native:mem";
import { __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_fs_os_read, __ntsc_fs_os_read_result, __ntsc_fs_os_write } from "./fs-os.ts";
import { __ntsc_fs_error, __ntsc_fs_fd, __ntsc_fs_type_error } from "./index.ts";
import { __ntsc_fs_callback, __ntsc_fs_later } from "./later.ts";

/** Checks `buffers` and gives the bytes there is room for. */
function __ntsc_fs_room(buffers: readonly Uint8Array[]): number {
  let room = 0, bytes = Array.isArray(buffers);
  if (bytes) {
    for (const buffer of buffers) {
      if (buffer instanceof Uint8Array) room += buffer.byteLength;
      else bytes = false;
    }
  }
  if (!bytes) throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "The \"buffers\" argument must be an ArrayBufferView[]. Received " + __ntsc_errors_received(buffers));
  return room;
}

function __ntsc_fs_readvSync(fdArg: unknown, buffers: readonly Uint8Array[], position?: number | null): number {
  const fd = __ntsc_fs_fd(fdArg), room = __ntsc_fs_room(buffers);
  if (room === 0) return 0;
  const bytes = __ntsc_fs_os_read(fd, room, typeof position === "number" ? position : -1), count = __ntsc_fs_os_read_result();
  if (count < 0) throw __ntsc_fs_error(count, "read", undefined, undefined);
  const from = __ntsc_string_data_address_native(bytes);
  let at = 0;
  for (const buffer of buffers) {
    const part = Math.min(buffer.byteLength, count - at);
    if (part <= 0) continue;
    mem.copy(__ntsc_buffer_bytes_address(buffer), from + at, part);
    at += part;
  }
  return count;
}

function __ntsc_fs_writevSync(fdArg: unknown, buffers: readonly Uint8Array[], position?: number | null): number {
  const fd = __ntsc_fs_fd(fdArg), size = __ntsc_fs_room(buffers);
  if (size === 0) return 0;
  const parts: string[] = [];
  for (const buffer of buffers) parts.push(__ntsc_buffer_byte_string(buffer));
  const written = __ntsc_fs_os_write(fd, parts.join(""), typeof position === "number" ? position : -1);
  if (written < 0) throw __ntsc_fs_error(written, "write", undefined, undefined);
  return written;
}

type __NtscFsVectors = (error: Error | null, bytes?: number, buffers?: readonly Uint8Array[]) => void;

function __ntsc_fs_readv(fd: unknown, buffers: readonly Uint8Array[], position: number | null | undefined | __NtscFsVectors, callback?: __NtscFsVectors): void {
  const done = typeof position === "function" ? position : __ntsc_fs_callback(position, callback);
  __ntsc_fs_later((): (() => void) => {
    const count = __ntsc_fs_readvSync(fd, buffers, typeof position === "function" ? null : position);
    return (): void => { done(null, count, buffers); };
  }, (error): void => { done(error, 0, buffers); });
}

function __ntsc_fs_writev(fd: unknown, buffers: readonly Uint8Array[], position: number | null | undefined | __NtscFsVectors, callback?: __NtscFsVectors): void {
  const done = typeof position === "function" ? position : __ntsc_fs_callback(position, callback);
  __ntsc_fs_later((): (() => void) => {
    const count = __ntsc_fs_writevSync(fd, buffers, typeof position === "function" ? null : position);
    return (): void => { done(null, count, buffers); };
  }, (error): void => { done(error, 0, buffers); });
}

export {
  __ntsc_fs_readv as readv, __ntsc_fs_readvSync as readvSync, __ntsc_fs_writev as writev, __ntsc_fs_writevSync as writevSync,
  __ntsc_fs_readv, __ntsc_fs_readvSync, __ntsc_fs_writev, __ntsc_fs_writevSync,
};
