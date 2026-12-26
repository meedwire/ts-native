import { foreign, type i64, type u64 } from "native:ffi";
const unionLib = foreign.lib("c");
const mixedReturn = unionLib.fn<() => i64 | number>("labs");
const mixedInput = unionLib.fn<(value: i64 | u64) => i64>("llabs");
