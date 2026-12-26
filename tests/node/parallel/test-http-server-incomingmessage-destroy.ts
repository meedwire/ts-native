// Port of test/parallel/test-http-server-incomingmessage-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { createServer, get } from "native:http";
import assert from "native:assert";

const server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  req.destroy(new Error('Destroy test'));
}));

function onUncaught(error: Error) {}

process.on('uncaughtException', common.mustNotCall(onUncaught));

server.listen(0, common.mustCall(() => {
  get({
    port: (server.address() as AddressInfo).port
  }, (res: IncomingMessage) => {
    res.resume();
  }).on('error', (error) => {
    assert.strictEqual(error.message, 'socket hang up');
    assert.strictEqual(error.code, 'ECONNRESET');
    server.close();
  });
}));
