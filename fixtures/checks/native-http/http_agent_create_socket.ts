// An agent whose createSocket is replaced on the instance (Node's internal hook):
// the request calls the replacement, and a callback with only the error (no
// socket) fails the request with that error and closes it. Compared with Node.
import { console } from "native:console";
import http from "native:http";
import type { ClientRequest, RequestOptions } from "native:http";
import type { Socket } from "native:net";
const agent = new http.Agent();
agent.createSocket = function(req: ClientRequest, options: RequestOptions, cb: (error: Error | null, socket?: Socket) => void): void {
  console.log("patched createSocket called " + typeof cb);
  cb(new Error("kaboom"));
};
const req = http.request({ agent: agent });
req.on("error", (err: Error): void => { console.log("error " + err.message); });
req.on("close", (): void => { console.log("close destroyed=" + String(req.destroyed)); console.log("AGENT_CREATE_SOCKET_DONE"); });
