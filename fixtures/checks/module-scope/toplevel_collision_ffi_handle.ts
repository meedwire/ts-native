import "native:string";
import { console } from "native:console";
import { collisionFfiProbeReadA } from "./toplevel_collision_ffi_handle_a";
import { collisionFfiProbeReadB } from "./toplevel_collision_ffi_handle_b";

// Handle de biblioteca `native:ffi` homonimo em dois modulos. O rename por
// colisao troca o nome da declaracao na IR (`X` -> `X__<modulo>`); se a passada
// FFI procurar o handle pelo nome ORIGINAL, a declaracao `foreign.lib("c")` fica
// na IR e o emissor morre com `Unresolved identifier: foreign`. Foi o que
// derrubou o build Android: `__libc` em telemetry.ts, gles.ts e frame-packet.ts.
// A constante homonima ao lado prova que o rename continua separando os slots.
console.log("TOPLEVEL_COLLISION_FFI_HANDLE_START");
console.log("a=" + collisionFfiProbeReadA() + " b=" + collisionFfiProbeReadB());
if (collisionFfiProbeReadA() !== 4) throw new Error("modulo A: getpid ou slot errado");
if (collisionFfiProbeReadB() !== 64) throw new Error("modulo B: abs ou slot errado");
console.log("TOPLEVEL_COLLISION_FFI_HANDLE_DONE");
