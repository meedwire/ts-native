// The null pointer of C is the address zero: a `ptr` that is asked for `null` does not compile.
import { foreign, type ptr, type usize } from "native:ffi";

const malloc = foreign.lib("c").fn<(bytes: usize) => ptr>("malloc");
interface Room { readonly at: ptr }
const room: Room = { at: malloc(8) };
const inferred = malloc(8);

function empty(at: ptr): boolean {
  return at == undefined;
}
export const answers = [inferred === null, null !== room.at, malloc(8) === null, empty(inferred)];
export const place = room.at ?? 0;
