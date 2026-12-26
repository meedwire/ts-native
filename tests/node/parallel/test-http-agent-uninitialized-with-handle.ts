// Port of test/parallel/test-http-agent-uninitialized-with-handle.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong (types only): the fake _handle the test puts on the socket is declared on net.Socket.
// Adapted for TS Native Strong: computed keys of string-indexed objects go through common.getKey/setKey.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";

declare module "native:net" {
  interface Socket { _handle?: { ref(): void; readStart(): void } }
}

const agent = new http.Agent({
  keepAlive: true,
});
const socket = new net.Socket();
// If _handle exists then internals assume a couple methods exist.
socket._handle = {
  ref() { },
  readStart() { },
};

const server: import("native:http").Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end();
})).listen(0, common.mustCall(() => {
  const req = new http.ClientRequest(`http://localhost:${(server.address() as AddressInfo).port}/`);

  // Manually add the socket without a _handle.
  common.setKey(agent.freeSockets, agent.getName(req), [socket]);
  // Now force the agent to use the socket and check that _handle exists before
  // calling asyncReset().
  agent.addRequest(req, {});
  req.on('response', common.mustCall(() => {
    server.close();
  }));
  req.end();
}));
