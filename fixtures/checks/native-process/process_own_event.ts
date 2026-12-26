// The names the program emits by itself are events of `process` as the others are, and a name only known at run time is accepted.
import { console } from "native:console";
import process from "native:process";

process.on("reload", (what: string) => console.log("reload", what));
process.once("SIGUSR2", () => console.log("asked by the program"));
const names: string[] = ["one", "two"];
for (const name of names) process.on(name, () => console.log("late", name));
console.log(process.emit("reload", "settings"), process.emit("SIGUSR2"), process.emit("SIGUSR2"));
console.log(process.listenerCount("one"), process.listenerCount("reload"));
process.on("exit", (code: number) => console.log("exit", code));
