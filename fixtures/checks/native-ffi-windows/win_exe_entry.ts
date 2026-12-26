// EXE do Windows: o mesmo assembly `shared` ligado sem `-shared`. O codigo de topo roda na
// inicializacao da CRT (.CRT$XCU -> main, uma vez); sair com codigo e ExitProcess, que o
// processo pai le (aqui 42). Sem ExitProcess o codigo de saida e 0.
import "native:string";
import { foreign } from "native:ffi";
import type { u32 } from "native:ffi";
import { win32WriteLine } from "../../../packages/native-win32/src/console.ts";

const exeKernel = foreign.lib("kernel32");
const exeExitProcess = exeKernel.fn<(code: u32) => void>("ExitProcess");

win32WriteLine("exe: top-level rodou");
let total = 0;
for (let i = 1; i <= 10; i++) total += i;
if (total === 55) win32WriteLine("exe: soma ok");
exeExitProcess(42);
