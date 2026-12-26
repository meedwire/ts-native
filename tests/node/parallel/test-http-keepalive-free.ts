// Port of test/parallel/test-http-keepalive-free.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

import http from "native:http";

for (const method of ['abort', 'destroy'] as const) {
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end(req.url!);
  }));
  server.listen(0, common.mustCall(() => {
    const agent = new http.Agent({ keepAlive: true });

    const req: import("native:http").ClientRequest = http
      .request({
        port: (server.address() as AddressInfo).port,
        agent
      })
      .on('socket', common.mustCall((socket: Socket) => {
        socket.on('free', common.mustCall());
      }))
      .on('response', common.mustCall((res: IncomingMessage) => {
        assert.strictEqual(req.destroyed, false);
        res.on('end', () => {
          assert.strictEqual(req.destroyed, true);
          req[method]();
          assert.strictEqual(req.socket!.destroyed, false);
          agent.destroy();
          server.close();
        }).resume();
      }))
      .end();
    assert.strictEqual(req.destroyed, false);
  }));
}
