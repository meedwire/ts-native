// Port of test/parallel/test-http-remove-connection-header-persists-connection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import type { IncomingMessage } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";

import net from "native:net";
import http from "native:http";

const server = http.createServer(function(request, response) {
  // When the connection header is removed, for HTTP/1.1 the connection should still persist.
  // For HTTP/1.0, the connection should be closed after the response automatically.
  response.removeHeader('connection');

  if (request.httpVersion === '1.0') {
    const socket = request.socket;
    response.on('finish', common.mustCall(function() {
      assert.ok(socket.writableEnded);
    }));
  }

  response.end('beep boop\n');
});

const agent = new http.Agent({ keepAlive: true });

function makeHttp11Request(cb: (socket: Socket) => void) {
  http.get({
    port: (server.address() as AddressInfo).port,
    agent
  }, function(res: IncomingMessage) {
    const socket = res.socket;

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.headers.connection, undefined);

    res.setEncoding('ascii');
    let response = '';
    res.on('data', function(chunk: string) {
      response += chunk;
    });
    res.on('end', function() {
      assert.strictEqual(response, 'beep boop\n');

      // Wait till next tick to ensure that the socket is returned to the agent before
      // we continue to the next request
      process.nextTick(function() {
        cb(socket);
      });
    });
  });
}

function makeHttp10Request(cb: { (): void; (this: Socket, hadError: boolean): void; }) {
  // We have to manually make HTTP/1.0 requests since Node does not allow sending them:
  const socket: Socket = net.connect({ port: (server.address() as AddressInfo).port }, function() {
    socket.write('GET / HTTP/1.0\r\n' +
               'Host: localhost:' + (server.address() as AddressInfo).port + '\r\n' +
                '\r\n');
    socket.resume(); // Ignore the response itself

    socket.on('close', cb);
  });
}

server.listen(0, function() {
  makeHttp11Request(function(firstSocket: Socket) {
    makeHttp11Request(function(secondSocket: Socket) {
      // Both HTTP/1.1 requests should have used the same socket:
      assert.strictEqual(firstSocket, secondSocket);

      makeHttp10Request(function() {
        server.close();
      });
    });
  });
});
