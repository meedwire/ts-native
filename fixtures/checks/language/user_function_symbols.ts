import { console } from "native:console";
import { foreign, type i32 } from "native:ffi";

// User functions do not take over symbols of the entry point or of the C
// library: a `function main()` collided with the program entry at link time,
// and a user `getpid` became the `getpid` the FFI wrapper below calls.
const libc = foreign.lib("c");
const systemPid = libc.fn<() => i32>("getpid");

function main(): string {
  return "user main";
}

function getpid(): number {
  return -7;
}

function write(text: string): string {
  return "user write " + text;
}

const viaValue = write;
console.log(main());
console.log("system pid positive " + (systemPid() > 0));
console.log("user getpid " + getpid());
console.log(viaValue("x"));
console.log("USER_FUNCTION_SYMBOLS_DONE");
