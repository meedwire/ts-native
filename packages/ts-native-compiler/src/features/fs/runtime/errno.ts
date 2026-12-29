/** Where the errno of a thread is, where fs-os.linux.ts is not used. */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";

export const __ntsc_fs_errno_address = foreign.lib("c").fn<() => ptr>("__errno_location");
