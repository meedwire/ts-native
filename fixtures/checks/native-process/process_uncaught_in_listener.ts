// An 'uncaughtException' listener that throws: its error ends the program, with 7, instead of coming back to the listener.
import { console } from "native:console";
import { process } from "native:process";
import { setTimeout } from "native:timers";

let times = 0;
process.on("uncaughtException", (error: unknown) => {
  times += 1;
  console.log("listener", times, error instanceof Error ? error.message : "");
  if (times === 2) throw new Error("no listener");
});
process.on("exit", (code) => {
  console.log("exit", code);
  process.exitCode = 0;
});
setTimeout(() => { throw new Error("primeiro"); }, 1);
setTimeout(() => { throw new Error("segundo"); }, 5);
setTimeout(() => { console.log("nunca"); }, 1000);
