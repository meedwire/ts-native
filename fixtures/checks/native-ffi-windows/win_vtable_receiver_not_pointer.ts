// Negativo: o receptor (`this`) de um metodo por vtable precisa ser ponteiro, nunca numero solto.
import { foreign } from "native:ffi";
import type { i32 } from "native:ffi";

const com = foreign.table("vtable", { receiver: 0 });
export const release = com.fn<(self: i32) => i32>(2);
