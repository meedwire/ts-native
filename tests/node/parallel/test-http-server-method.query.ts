// Port of test/parallel/test-http-server-method.query.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { strictEqual } from "native:assert";
import { createServer, request } from "native:http";

const server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  strictEqual(req.method, 'QUERY');
  res.end('OK');
}));

server.listen(0, common.mustCall(() => {
  const req = request({ port: (server.address() as AddressInfo).port, method: 'QUERY' }, common.mustCall((res: IncomingMessage) => {
    strictEqual(res.statusCode, 200);

    let buffer = '';
    res.setEncoding('utf-8');

    res.on('data', (c: string) => buffer += c);
    res.on('end', common.mustCall(() => {
      strictEqual(buffer, 'OK');
      server.close();
    }));
  }));

  req.end();
}));
