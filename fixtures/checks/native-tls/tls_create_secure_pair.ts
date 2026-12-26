// tls.createSecurePair (DEP0064): the warning once, a pair whose `encrypted`
// side is a Duplex and `cleartext` a TLSSocket, destroy(), a null context
// replaced by a default one; and events.EventEmitter.EventEmitter is the class.
// Checked against Node.
import { console } from "native:console";
import process from "native:process";
import tls from "native:tls";
import events from "native:events";
import { Duplex } from "native:stream";
import "native:string";

process.on("warning", (warning: Error): void => {
  console.log("warning", warning.name, (warning as Error & { code?: string }).code, warning.message);
});
const first = tls.createSecurePair();
const second = tls.createSecurePair(null, true, false, false);
console.log(first.encrypted instanceof Duplex, first.cleartext instanceof tls.TLSSocket, second.cleartext instanceof tls.TLSSocket);
console.log(typeof first.destroy, first.credentials !== undefined);
first.destroy();
second.destroy();
console.log(events.EventEmitter.EventEmitter === events.EventEmitter);
