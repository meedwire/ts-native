// Port of test/parallel/test-http-req-close-robust-from-tampering.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: EventEmitter internals (req.client._events).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import { createServer } from "native:http";
import { connect } from "native:net";

// Make sure that calling the semi-private close() handlers manually doesn't
// cause an error.

const server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  req.client._events.close.forEach((fn) => { fn.bind(req)(); });
}));

server.unref();

server.listen(0, common.mustCall(() => {
  const client = connect((server.address() as AddressInfo).port);

  const req = [
    'POST / HTTP/1.1',
    'Host: example.com',
    'Content-Length: 11',
    '',
    'hello world',
  ].join('\r\n');

  client.end(req);
}));
