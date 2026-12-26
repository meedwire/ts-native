// The pipelines the driver compiled, kept in a file between two runs of the program: compiling one takes a cheap phone more than 100 ms,
// and reading it back almost nothing. The driver knows its own data: what another driver or another version of it left, it ignores.
import { foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { readHandle, vkCreatePipelineCache, vkGetPipelineCacheData, vkMark, vkMmap, vkRelease, vkTemp } from "./vk.ts";

const cacheLibc = foreign.lib("c");
const cacheOpen = cacheLibc.fn<(path: utf8, flags: i32) => i32>("open");
const cacheCreate = cacheLibc.fn<(path: utf8, mode: u32) => i32>("creat");
const cacheRead = cacheLibc.fn<(file: i32, to: ptr, bytes: usize) => isize>("read");
const cacheWrite = cacheLibc.fn<(file: i32, from: ptr, bytes: usize) => isize>("write");
const cacheSeek = cacheLibc.fn<(file: i32, offset: isize, from: i32) => isize>("lseek");
const cacheClose = cacheLibc.fn<(file: i32) => i32>("close");
const cacheRename = cacheLibc.fn<(from: utf8, to: utf8) => i32>("rename");
const cacheUnmap = cacheLibc.fn<(address: ptr, bytes: usize) => i32>("munmap");

const VK_STYPE_PIPELINE_CACHE_CREATE_INFO = 17;
// More than this is not what one program compiles: it is not read.
const CACHE_MOST_BYTES = 32 << 20;

function cacheRoom(bytes: number): number { return mem.addr(vkMmap(0, bytes, 3, 0x22, -1, 0)); }

let cacheFile = "";
// Where the pipelines are kept: said before the device is created. Without it they last as long as the process.
export function keepPipelinesIn(path: string): void { cacheFile = path; }

export class VulkanPipelineCache {
  device: number;
  handle = 0;
  // Of what the file has: the driver only adds to it.
  saved = 0;

  constructor(device: number) {
    this.device = device;
    let bytes = 0, data = 0;
    const file = cacheFile === "" ? -1 : cacheOpen(cacheFile, 0);
    if (file >= 0) {
      bytes = cacheSeek(file, 0, 2);
      if (bytes > 0 && bytes <= CACHE_MOST_BYTES) {
        data = cacheRoom(bytes);
        cacheSeek(file, 0, 0);
        if (cacheRead(file, data, bytes) === bytes) this.saved = bytes;
      }
      cacheClose(file);
    }
    const mark = vkMark(), info = vkTemp(40), out = vkTemp(16);
    mem.writeU32(info, 0, VK_STYPE_PIPELINE_CACHE_CREATE_INFO);
    mem.writeUsize(info, 24, this.saved);
    mem.writeUsize(info, 32, this.saved === 0 ? 0 : data);
    // Without a cache the pipelines are compiled every time, and that is all.
    if (vkCreatePipelineCache(device, info, 0, out) === 0) this.handle = readHandle(out);
    vkRelease(mark);
    if (data !== 0) cacheUnmap(data, bytes);
  }

  // Leaves in the file what was compiled since the last time. Another name first: a program that ends halfway leaves the old file whole.
  save(): void {
    if (this.handle === 0 || cacheFile === "") return;
    const mark = vkMark(), size = vkTemp(16);
    let bytes = vkGetPipelineCacheData(this.device, this.handle, size, 0) === 0 ? mem.readUsize(size, 0) : 0;
    if (bytes > 0 && bytes !== this.saved && bytes <= CACHE_MOST_BYTES) {
      const taken = bytes, data = cacheRoom(taken);
      if (vkGetPipelineCacheData(this.device, this.handle, size, data) === 0) {
        bytes = mem.readUsize(size, 0);
        const next = cacheFile + ".next", file = cacheCreate(next, 0o600);
        if (file >= 0) {
          const whole = cacheWrite(file, data, bytes) === bytes;
          cacheClose(file);
          if (whole && cacheRename(next, cacheFile) === 0) this.saved = bytes;
        }
      }
      cacheUnmap(data, taken);
    }
    vkRelease(mark);
  }
}
