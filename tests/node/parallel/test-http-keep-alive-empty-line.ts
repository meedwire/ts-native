// Port of test/parallel/test-http-keep-alive-empty-line.mjs (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: after setEncoding('utf-8') the client's 'data' chunks are strings.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import { createServer } from "native:http";
import { connect } from "native:net";

// This test ensures that data like an empty line (`\r\n`) recevied by the
// server after a request, does not reset the keep-alive timeout. See
// https://github.com/nodejs/node/issues/58140.

const server: import("native:http").Server = createServer({
  connectionsCheckingInterval: 100,
  headersTimeout: 100,
  keepAliveTimeout: 300
}, (req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(404);
  res.end();

  req.socket.on('close', common.mustCall(() => {
    server.close();
  }));
});

server.listen(0, () => {
  const client: import("native:net").Socket = connect({
    host: 'localhost',
    port: (server.address() as AddressInfo).port,
  }, () => {
    client.write(
      'GET / HTTP/1.1\r\n' +
          'Host: localhost:3000\r\n' +
          'Content-Length: 0\r\n' +
          '\r\n'
    );

    let response = '';
    let responseReceived = false;

    client.setEncoding('utf-8');
    client.on('data', (chunk: string) => {
      response += chunk;

      // Check if we've received the full header (ending with \r\n\r\n)
      if (response.includes('\r\n\r\n')) {
        responseReceived = true;
        const statusLine = response.split('\r\n')[0];
        const status = statusLine.split(' ')[1];
        assert.strictEqual(status, '404');
        client.write('\r\n');
      }
    });
    client.on('end', common.mustCall(() => {
      assert.ok(responseReceived);
    }));
  });
});
