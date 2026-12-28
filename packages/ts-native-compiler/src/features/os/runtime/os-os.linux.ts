/** native:os on Linux. */
import { __ntsc_os_linux_text } from "./kernel-linux.ts";

export {
  __ntsc_os_os_type,
  __ntsc_os_os_uname,
  __ntsc_os_os_hostname,
  __ntsc_os_os_totalmem,
  __ntsc_os_os_freemem,
  __ntsc_os_os_cpus,
  __ntsc_os_os_AF_INET6,
  __ntsc_os_os_AF_LINK,
  __ntsc_os_os_family,
  __ntsc_os_os_mac_offset,
} from "./kernel-linux.ts";

export const __ntsc_os_os_platform = "linux";

/** Seconds since the system started, the time asleep included. */
export function __ntsc_os_os_uptime(): number {
  return Number(__ntsc_os_linux_text("/proc/uptime").split(" ")[0]);
}
