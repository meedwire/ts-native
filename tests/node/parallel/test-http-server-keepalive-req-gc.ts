// Port of test/parallel/test-http-server-keepalive-req-gc.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --expose-gc
import { setImmediate } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import { onGC } from "../common/gc.ts";
import { createServer } from "native:http";
import { connect } from "native:net";

// Make sure that for HTTP keepalive requests, the req object can be
// garbage collected once the request is finished.
// Refs: https://github.com/nodejs/node/issues/9668

let client: Socket;
const server: import("native:http").Server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  onGC(req, { ongc: common.mustCall(() => { server.close(); }) });
  req.resume();
  req.on('end', common.mustCall(() => {
    setImmediate(async () => {
      client.end();
      await globalThis.gc({ type: 'major', execution: 'async' });
      await globalThis.gc({ type: 'major', execution: 'async' });
    });
  }));
  res.end('hello world');
}));

server.listen(0, common.mustCall(() => {
  client = connect((server.address() as AddressInfo).port);

  const req = [
    'POST / HTTP/1.1',
    `Host: localhost:${(server.address() as AddressInfo).port}`,
    'Connection: keep-alive',
    'Content-Length: 11',
    '',
    'hello world',
    '',
  ].join('\r\n');

  client.write(req);
  client.unref();
}));
