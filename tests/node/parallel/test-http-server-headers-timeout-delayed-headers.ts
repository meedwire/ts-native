// Port of test/parallel/test-http-server-headers-timeout-delayed-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import { createServer } from "native:http";
import { connect } from "native:net";

// This test validates that the server returns 408
// after server.headersTimeout if the client
// pauses before start sending the request.

let sendDelayedRequestHeaders: () => void | undefined;
const headersTimeout = common.platformTimeout(2000);
const server = createServer({
  headersTimeout,
  requestTimeout: 0,
  keepAliveTimeout: 0,
  connectionsCheckingInterval: headersTimeout / 4,
}, common.mustNotCall());
server.on('connection', common.mustCall(() => {
  assert.strictEqual(typeof sendDelayedRequestHeaders, 'function');
  sendDelayedRequestHeaders();
}));

assert.strictEqual(server.headersTimeout, headersTimeout);

// Check that timeout event is not triggered
server.once('timeout', common.mustNotCall((socket: Socket) => {
  socket.destroy();
}));

server.listen(0, common.mustCall(() => {
  const client = connect((server.address() as AddressInfo).port);
  let response = '';

  client.setEncoding('utf8');
  client.on('data', common.mustCall((chunk: string) => {
    response += chunk;
  }));

  client.on('error', () => {
    // Ignore errors like 'write EPIPE' that might occur while the request is
    // sent.
  });

  client.on('close', common.mustCall(() => {
    assert.strictEqual(
      response,
      'HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n'
    );
    server.close();
  }));

  client.resume();

  sendDelayedRequestHeaders = common.mustCall(() => {
    setTimeout(() => {
      client.write(
        'POST / HTTP/1.1\r\n' +
        'Content-Length: 20\r\n' +
        'Connection: close\r\n\r\n' +
        '12345678901234567890\r\n\r\n'
      );
    }, common.platformTimeout(headersTimeout * 2)).unref();
  });
}));
