// Port of test/parallel/test-http-client-res-destroyed.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

{
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end('asd');
  }));

  server.listen(0, common.mustCall(() => {
    http.get({
      port: (server.address() as AddressInfo).port
    }, common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.destroyed, false);
      res.destroy();
      assert.strictEqual(res.destroyed, true);
      res.on('close', common.mustCall(() => {
        server.close();
      }));
    }));
  }));
}

{
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end('asd');
  }));

  server.listen(0, common.mustCall(() => {
    http.get({
      port: (server.address() as AddressInfo).port
    }, common.mustCall((res: IncomingMessage) => {
      assert.strictEqual(res.destroyed, false);
      res.on('close', common.mustCall(() => {
        assert.strictEqual(res.destroyed, true);
        server.close();
      })).resume();
    }));
  }));
}
