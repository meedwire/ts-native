// Port of test/parallel/test-http-client-keep-alive-hint.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer(
  { keepAliveTimeout: common.platformTimeout(60000) },
  function(req: IncomingMessage, res: ServerResponse) {
    req.resume();
    res.writeHead(200, { 'Connection': 'keep-alive', 'Keep-Alive': 'timeout=1' });
    res.end('FOO');
  }
);

server.listen(0, common.mustCall(() => {
  http.get({ port: (server.address() as AddressInfo).port }, (res: IncomingMessage) => {
    assert.strictEqual(res.statusCode, 200);

    res.resume();
    server.close();
  });
}));


// This timer should never go off as the agent will parse the hint and terminate earlier
setTimeout(common.mustNotCall(), common.platformTimeout(3000)).unref();
