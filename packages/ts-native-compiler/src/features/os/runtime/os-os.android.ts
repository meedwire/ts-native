/** Android is the kernel of Linux, with its files of /proc closed to the apps: the time since it started comes from the clock, and `cpus()` is empty where /proc/stat is not read. */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";

export {
  __ntsc_os_os_type,
  __ntsc_os_os_uname,
  __ntsc_os_os_hostname,
  __ntsc_os_os_totalmem,
  __ntsc_os_os_freemem,
  __ntsc_os_os_cpus,
} from "./kernel-linux.ts";

const __ntsc_os_android = foreign.lib("c");
const __ntsc_os_android_malloc = __ntsc_os_android.fn<(size: usize) => ptr>("malloc");
const __ntsc_os_android_free = __ntsc_os_android.fn<(address: ptr) => void>("free");
const __ntsc_os_android_clock = __ntsc_os_android.fn<(clock: i32, time: ptr) => i32>("clock_gettime");

export const __ntsc_os_os_platform = "android";
/** CLOCK_BOOTTIME, the time asleep included. */
const __NTSC_OS_ANDROID_BOOT = 7;

export function __ntsc_os_os_uptime(): number {
  const time = __ntsc_os_android_malloc(16);
  __ntsc_os_android_clock(__NTSC_OS_ANDROID_BOOT, time);
  const seconds = mem.readUsize(time, 0) + mem.readUsize(time, 8) / 1000000000;
  __ntsc_os_android_free(time);
  return seconds;
}
