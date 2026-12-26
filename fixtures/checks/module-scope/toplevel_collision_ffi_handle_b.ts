import { foreign, type i32 } from "native:ffi";

const COLLISION_FFI_PROBE_LIBC = foreign.lib("c");
export const COLLISION_FFI_PROBE_TAG = 64;
const collisionFfiProbeAbs = COLLISION_FFI_PROBE_LIBC.fn<(value: i32) => i32>("abs");

export function collisionFfiProbeReadB(): number { return collisionFfiProbeAbs(-7) === 7 ? COLLISION_FFI_PROBE_TAG : -1; }
