// Port of test/parallel/test-http-server-keepalive-end.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import { createServer } from "native:http";
import { connect } from "native:net";

// Make sure that for HTTP keepalive requests, the .on('end') event is emitted
// on the incoming request object, and that the parser instance does not hold
// on to that request object afterwards.

const server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  req.on('end', common.mustCall(() => {
    const parser = req.socket.parser;
    assert.strictEqual(parser.incoming, req);
    process.nextTick(() => {
      assert.strictEqual(parser.incoming, null);
    });
  }));
  res.end('hello world');
}));

server.unref();

server.listen(0, common.mustCall(() => {
  const client = connect((server.address() as AddressInfo).port);

  const req = [
    'POST / HTTP/1.1',
    `Host: localhost:${(server.address() as AddressInfo).port}`,
    'Connection: keep-alive',
    'Content-Length: 11',
    '',
    'hello world',
    '',
  ].join('\r\n');

  client.end(req);
}));
