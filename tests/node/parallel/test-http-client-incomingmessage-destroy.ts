// Port of test/parallel/test-http-client-incomingmessage-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { createServer, get } from "native:http";
import assert from "native:assert";

const server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.write('Part of res.');
}));

function onUncaught(error: { message: unknown; }) {
  assert.strictEqual(error.message, 'Destroy test');
  server.close();
}

process.on('uncaughtException', common.mustCall(onUncaught));

server.listen(0, () => {
  get({
    port: (server.address() as AddressInfo).port
  }, common.mustCall((res: IncomingMessage) => {
    const err = new Error('Destroy test');
    assert.strictEqual(res.errored, null);
    res.destroy(err);
    assert.strictEqual(res.closed, false);
    assert.strictEqual(res.errored, err);
    res.on('close', () => {
      assert.strictEqual(res.closed, true);
    });
  }));
});
