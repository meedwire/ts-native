// captureRejections: a listener's rejected promise reaches the emitter's
// 'error' event, with the emitter's own option or with the global
// events.captureRejections; a listener that does not return a promise is
// unaffected. Compared with Node.
import { console } from "native:console";
import events, { EventEmitter } from "native:events";

const own = new EventEmitter({ captureRejections: true });
own.on("error", (error: Error): void => console.log("own error: " + error.message));
own.on("job", async (name: string): Promise<void> => {
  throw new Error("failed " + name);
});
own.on("job", (name: string): void => console.log("sync listener ran for " + name));
own.emit("job", "a");
console.log("emitted a");

events.captureRejections = true;
const global = new EventEmitter();
global.on("error", (error: Error): void => console.log("global error: " + error.message));
global.on("job", async (name: string): Promise<void> => {
  await Promise.resolve();
  throw new Error("later " + name);
});
global.emit("job", "b");
const fine = new EventEmitter();
fine.on("job", async (name: string): Promise<string> => "ok " + name);
fine.emit("job", "c");
console.log("emitted b and c");
