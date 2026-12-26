// `C.prototype` also works through a value typed as the class constructor
// (`const C = http.ClientRequest`, `const L = Local`), not only through the
// class's name; an instance is not a class value. Compared with Node.
import { console } from "native:console";
import http from "native:http";
import "native:string";
const OM = http.OutgoingMessage;
const CR = http.ClientRequest;
class Local { hello(): string { return "hi"; } }
const L = Local;
const inst = new Local();
console.log(typeof OM.prototype.setHeader, typeof CR.prototype.abort, typeof L.prototype.hello, L.prototype.hello.call(inst), typeof inst.hello);
