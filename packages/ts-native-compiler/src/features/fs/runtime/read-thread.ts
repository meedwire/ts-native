/** The targets where native:fs does not read files (fs-os.ts): there is never a job, so readFile makes the call that throws. */
import { abi } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";

"use raw";

function ntsc_fs_read_new(_fd: i32, _flags: i32, _timer: usize, _room: ptr, _size: usize, _pathBytes: usize): ptr { return 0; }
abi.c(ntsc_fs_read_new);
function ntsc_fs_read_path(job: ptr): ptr { return job; }
abi.c(ntsc_fs_read_path);
function ntsc_fs_read_start(_job: ptr): void {}
abi.c(ntsc_fs_read_start);
function ntsc_fs_read_done(_job: ptr): i32 { return 0; }
abi.c(ntsc_fs_read_done);
function ntsc_fs_read_failed(_job: ptr): i32 { return 0; }
abi.c(ntsc_fs_read_failed);
function ntsc_fs_read_opened(_job: ptr): i32 { return 0; }
abi.c(ntsc_fs_read_opened);
function ntsc_fs_read_filled(_job: ptr): usize { return 0; }
abi.c(ntsc_fs_read_filled);
function ntsc_fs_read_bytes(job: ptr): ptr { return job; }
abi.c(ntsc_fs_read_bytes);
function ntsc_fs_read_length(_job: ptr): usize { return 0; }
abi.c(ntsc_fs_read_length);
function ntsc_fs_read_free(_job: ptr): void {}
abi.c(ntsc_fs_read_free);
