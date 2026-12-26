// Port of test/parallel/test-http-server-close-idle-wait-response.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

import { createServer, get } from "native:http";

const server = createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  req.resume();

  setTimeout(common.mustCall(() => {
    res.writeHead(204, { 'Connection': 'keep-alive', 'Keep-Alive': 'timeout=1' });
    res.end();
  }), common.platformTimeout(1000));
}));

server.listen(0, function() {
  const port = (server.address() as AddressInfo).port;

  get(`http://localhost:${port}`, common.mustCall((res: IncomingMessage) => {
    server.close();
  })).on('finish', common.mustCall(() => {
    setTimeout(common.mustCall(() => {
      server.closeIdleConnections();
    }), common.platformTimeout(500));
  }));
});
