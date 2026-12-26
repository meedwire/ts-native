import { console } from "native:console";
import { EventEmitter } from "native:events";
import "native:string";

// Node's EventEmitter: many listeners and arguments, once, prepend, removal
// during emit, newListener/removeListener, 'error' without a listener throws,
// eventNames/listenerCount/listeners. Checked against Node.

const emitter = new EventEmitter();
let log = "";
function first(a: unknown, b: unknown, c: unknown): void {
  log += "first(" + a + "," + b + "," + c + ") ";
}
function second(): void {
  log += "second ";
}
emitter.on("data", first);
emitter.on("data", second);
for (let i = 0; i < 6; i++) emitter.on("many", (): void => {
  log += "m" + i + " ";
});
emitter.once("data", (): void => {
  log += "once ";
});
emitter.prependListener("data", (): void => {
  log += "prepended ";
});
console.log("emit " + emitter.emit("data", 1, "two", 3) + " " + log);
log = "";
emitter.emit("data", 4, 5, 6);
console.log("again " + log);
log = "";
emitter.emit("many");
console.log("many " + log + emitter.listenerCount("many"));

emitter.on("newListener", (name: unknown): void => {
  log += "new:" + name + " ";
});
emitter.on("removeListener", (name: unknown): void => {
  log += "removed:" + name + " ";
});
log = "";
emitter.on("x", second);
emitter.removeListener("x", second);
console.log("meta " + log);

const selfRemoving = new EventEmitter();
let calls = "";
function a(): void {
  calls += "a ";
  selfRemoving.removeListener("go", b);
}
function b(): void {
  calls += "b ";
}
selfRemoving.on("go", a);
selfRemoving.on("go", b);
selfRemoving.emit("go");
selfRemoving.emit("go");
console.log("removal during emit " + calls);

console.log("names " + emitter.eventNames().join(",") + " count " + emitter.listeners("data").length);
console.log("no listener " + emitter.emit("nothing"));
try {
  emitter.emit("error", new Error("boom"));
} catch (error) {
  if (error instanceof Error) console.log("error thrown " + error.message);
}
console.log("EVENTS_NODE_SEMANTICS_DONE");
