// Port of test/parallel/test-http-header-badrequest.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import { mustCall } from "../common/index.ts";
import assert from "native:assert";
import { createServer } from "native:http";
import { createConnection } from "native:net";

const server = createServer();

server.on('request', mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.write('asd', () => {
    res.socket!.emit('error', new Error('kaboom'));
  });
}));

server.listen(0, mustCall(() => {
  const c = createConnection((server.address() as AddressInfo).port);
  let received = '';

  c.on('connect', mustCall(() => {
    c.write('GET /blah HTTP/1.1\r\nHost: example.com\r\n\r\n');
  }));
  c.on('data', mustCall((data) => {
    received += data.toString();
  }));
  c.on('end', mustCall(() => {
    // Should not include anything else after asd.
    assert.strictEqual(received.indexOf('asd\r\n'), received.length - 5);
    c.end();
  }));
  c.on('close', mustCall(() => server.close()));
}));
