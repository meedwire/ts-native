// Port of test/parallel/test-http-client-response-timeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => res.flushHeaders());

server.listen(common.mustCall(() => {
  const req: import("native:http").ClientRequest =
    http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {
      res.on('timeout', common.mustCall(() => req.destroy()));
      res.setTimeout(1);
      server.close();
    }));
}));
