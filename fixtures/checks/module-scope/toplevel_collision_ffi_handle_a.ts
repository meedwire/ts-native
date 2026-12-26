import { foreign, type i32 } from "native:ffi";

const COLLISION_FFI_PROBE_LIBC = foreign.lib("c");
export const COLLISION_FFI_PROBE_TAG = 4;
const collisionFfiProbeGetpid = COLLISION_FFI_PROBE_LIBC.fn<() => i32>("getpid");

export function collisionFfiProbeReadA(): number { return collisionFfiProbeGetpid() > 0 ? COLLISION_FFI_PROBE_TAG : -1; }
