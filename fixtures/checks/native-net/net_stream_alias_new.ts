// `new net.Stream()` (Node's legacy alias of Socket) makes a Socket, like
// `new net.Socket()`; it used to fail to compile (NewExpression). Compared with Node.
import net from "native:net";
import { console } from "native:console";
import "native:string";
const a = new net.Socket({});
console.log(a instanceof net.Socket);
const b = new net.Stream({});
console.log(b instanceof net.Socket);
