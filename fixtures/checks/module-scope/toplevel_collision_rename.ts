import "native:string";
import { console } from "native:console";
import { scopeProbeBoxA, scopeProbeReadA } from "./toplevel_collision_rename_a";
import { scopeProbeBoxB, scopeProbeReadB } from "./toplevel_collision_rename_b";

// O escopo de topo do emissor e global e plano: sem o rename por colisao, as
// funcoes dos DOIS modulos leem o slot do ultimo `const` e isto imprime 64/64,
// sem erro nenhum. E o miscompile silencioso de module-scope.
console.log("TOPLEVEL_COLLISION_RENAME_START");
console.log("a=" + scopeProbeReadA() + " b=" + scopeProbeReadB());
if (scopeProbeReadA() !== 4) throw new Error("modulo A leu o slot do modulo B");
if (scopeProbeReadB() !== 64) throw new Error("modulo B leu o slot errado");
// The binding read by a shorthand property is renamed with its declaration; the property keeps its name.
if (scopeProbeBoxA().SCOPE_PROBE_HEADER !== 4 || scopeProbeBoxB().SCOPE_PROBE_HEADER !== 64) throw new Error("shorthand leu o slot errado");
console.log("TOPLEVEL_COLLISION_RENAME_DONE");
