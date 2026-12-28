// A listener that nothing would ever call does not compile: a name written wrong, an event of Node that does not exist here, a signal the system gives to nobody.
import { console } from "native:console";
import process from "native:process";

process.on("exti", () => console.log("never"));
process.once("rejectionHandled", () => console.log("never"));
for (const signal of ["SIGTERM", "SIGKILL"] as const) process.on(signal, () => console.log("never"));
process.on("SIGSEGV", () => console.log("never"));
process.off("beforExit", () => console.log("never"));
