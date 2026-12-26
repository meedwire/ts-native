import { foreign, type usize, type voidptr } from "native:ffi";

const libc = foreign.lib("c");

export const malloc = libc.fn<(size: usize) => voidptr>("malloc");
export const free = libc.fn<(pointer: voidptr) => void>("free");
