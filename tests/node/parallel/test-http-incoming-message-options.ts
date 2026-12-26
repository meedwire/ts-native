// Port of test/parallel/test-http-incoming-message-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: a property the test adds to an object goes through Object.assign (the same object, the same write).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";
const readableHighWaterMark = 1024;
const server = http.createServer((req: IncomingMessage, res: ServerResponse) => { res.end(); });

server.listen(0, common.mustCall(() => {
  const req: import("native:http").ClientRequest = http.request({
    port: (server.address() as AddressInfo).port,
    createConnection(options) {
      Object.assign(options, { readableHighWaterMark: readableHighWaterMark });
      return net.createConnection(options as import("native:net").SocketConnectOpts);
    }
  }, common.mustCall((res: IncomingMessage) => {
    assert.strictEqual(res.socket, req.socket);
    assert.strictEqual(res.socket.readableHighWaterMark, readableHighWaterMark);
    assert.strictEqual(res.readableHighWaterMark, readableHighWaterMark);
    server.close();
  }));

  req.end();
}));
