// Port of test/parallel/test-http-catch-uncaughtexception.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const uncaughtCallback = common.mustCall(function(er: Error) {
  assert.strictEqual(er.message, 'get did fail');
});

process.on('uncaughtException', uncaughtCallback);

const server: import("native:http").Server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('bye');
}).listen(0, function(this: import("native:http").Server) {
  http.get({ port: (this.address() as AddressInfo).port }, function(res: IncomingMessage) {
    res.resume();
    throw new Error('get did fail');
  }).on('close', function() {
    server.close();
  });
});
