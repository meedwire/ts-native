import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";

const libc = foreign.lib("c");
const malloc = libc.fn<(size: usize) => ptr<"void">>("malloc");
const free = libc.fn<(value: ptr<"void">) => void>("free");

const mem = malloc(32);
free(mem);

console.log("NATIVE_FFI_MALLOC_FREE_DONE");
