// Port of test/parallel/test-http-server-delete-parser.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

import http from "native:http";

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.write('okay', common.mustCall(() => {
    delete res.socket!.parser;
  }));
  res.end();
}));

server.listen(0, '127.0.0.1', common.mustCall(() => {
  const req = http.request({
    port: (server.address() as AddressInfo).port,
    host: '127.0.0.1',
    method: 'GET',
  });
  req.end();
}));

server.unref();
