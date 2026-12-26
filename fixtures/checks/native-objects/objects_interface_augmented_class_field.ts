// A property that an interface adds to a class (augmenting a runtime class with
// `declare module`, or merging an interface into the program's own class) is
// kept when written: the class's objects get the key at run time. It used to be
// dropped in silence (KNOWN_ISSUES §122). Compared with Node.
import { console } from "native:console";
import { EventEmitter } from "native:events";

declare module "native:events" {
  interface EventEmitter { requests?: number; label?: string }
}

interface Box { note?: string }
class Box {
  size = 1;
}

const emitter = new EventEmitter();
console.log(emitter.requests, "requests" in emitter);
emitter.requests = 5;
emitter.requests += 1;
emitter.label = "main";
console.log(emitter.requests, emitter.label, "requests" in emitter, emitter.listenerCount("x"));

const box = new Box();
box.note = "kept";
console.log(box.size, box.note);
const other = new Box();
console.log(other.note, other.size);
