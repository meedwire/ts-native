// The EventTarget, Event, CustomEvent, DOMException, AbortSignal and
// AbortController globals, as Node's: listener order, duplicates ignored,
// once, a listener removed during dispatch skipped and one added reached, an
// object's handleEvent (with itself as `this`), Node's eventPhase/currentTarget
// after the first listener, stopImmediatePropagation, preventDefault on a
// cancelable event, a throwing listener as an uncaught exception on the next
// tick, `signal` removing a listener, onabort, abort() once with a DOMException
// AbortError, AbortSignal.abort/any, the illegal constructor, and
// events.getEventListeners on a target. Compared with Node.
import process from "native:process";
import { getEventListeners } from "native:events";
import { console } from "native:console";
import "native:string";

const log: string[] = [];
const target = new EventTarget();
const removed = (): void => { log.push("removed (unexpected)"); };
const first = (event: Event): void => {
  log.push("first phase=" + event.eventPhase + " current=" + (event.currentTarget === target) + " type=" + event.type);
  target.addEventListener("x", (): void => { log.push("added during dispatch"); });
  target.removeEventListener("x", removed);
};
target.addEventListener("x", first);
target.addEventListener("x", first);
target.addEventListener("x", (event: Event): void => {
  log.push("second phase=" + event.eventPhase + " current=" + (event.currentTarget === target));
});
target.addEventListener("x", removed);
const handler = {
  handleEvent(event: Event): void { log.push("object this=" + (this === handler) + " target=" + (event.target === target)); },
};
target.addEventListener("x", handler);
target.addEventListener("x", (): void => { log.push("once"); }, { once: true });
const event = new Event("x");
log.push("dispatch returned " + target.dispatchEvent(event) + " phase after=" + event.eventPhase);
log.push("listeners now " + getEventListeners(target, "x").length);
target.dispatchEvent(new Event("x"));

const stopper = new EventTarget();
stopper.addEventListener("s", (event: Event): void => { log.push("stop 1"); event.stopImmediatePropagation(); });
stopper.addEventListener("s", (): void => { log.push("stop 2 (unexpected)"); });
stopper.dispatchEvent(new Event("s"));

const cancel = new EventTarget();
cancel.addEventListener("c", (event: Event): void => { event.preventDefault(); });
log.push("cancelable returned " + cancel.dispatchEvent(new Event("c", { cancelable: true })) + ", not cancelable " + cancel.dispatchEvent(new Event("c")));

const custom = new CustomEvent<number>("d", { detail: 42 });
log.push("custom detail=" + custom.detail + " bubbles=" + custom.bubbles + " trusted=" + custom.isTrusted);

const controller = new AbortController();
const signalled = new EventTarget();
signalled.addEventListener("y", (): void => { log.push("signalled listener (unexpected)"); }, { signal: controller.signal });
log.push("abort listeners before=" + getEventListeners(controller.signal, "abort").length);
controller.signal.onabort = (event: Event): void => { log.push("onabort type=" + event.type + " trusted=" + event.isTrusted); };
controller.signal.addEventListener("abort", (): void => { log.push("abort listener aborted=" + controller.signal.aborted); });
controller.abort();
controller.abort();
signalled.dispatchEvent(new Event("y"));
const reason = controller.signal.reason;
log.push("reason DOMException=" + (reason instanceof DOMException) + " Error=" + (reason instanceof Error) +
  (reason instanceof DOMException ? " name=" + reason.name + " code=" + reason.code + " message=" + reason.message : ""));
try {
  controller.signal.throwIfAborted();
} catch (error) {
  log.push("throwIfAborted threw the reason=" + (error === reason));
}
log.push("AbortSignal.abort(x).reason=" + AbortSignal.abort("x").reason + " aborted=" + AbortSignal.abort().aborted);
const one = new AbortController();
const two = new AbortController();
const any = AbortSignal.any([one.signal, two.signal]);
any.addEventListener("abort", (): void => { log.push("any aborted reason=" + any.reason); });
two.abort("second");
one.abort("first");
try {
  // @ts-expect-error AbortSignal has no public constructor
  new AbortSignal();
} catch (error) {
  log.push("new AbortSignal: " + (error instanceof TypeError) + " " + (error instanceof Error ? error.message : ""));
}
const error = new DOMException("gone", "NotFoundError");
log.push("DOMException name=" + error.name + " code=" + error.code + " message=" + error.message);

process.on("uncaughtException", (caught: Error): void => {
  log.push("uncaught " + caught.message);
  let index = 0;
  while (index < log.length) {
    console.log(log[index]!);
    index += 1;
  }
});
const thrower = new EventTarget();
thrower.addEventListener("t", (): void => { throw new Error("from a listener"); });
thrower.dispatchEvent(new Event("t"));
log.push("after the throwing dispatch");
