// Port of test/parallel/test-http-server-keep-alive-defaults.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import http from "native:http";
import assert from "native:assert";

const bodySent = 'This is my request';

function assertResponse(headers: string, body: string, expectClosed?: boolean) {
  assert.match(headers, /Connection: keep-alive\r\n/m);
  assert.match(headers, /Keep-Alive: timeout=5\r\n/m);
  assert.match(body, /Hello World!/m);
}

function writeRequest(socket: Socket) {
  socket.write('POST / HTTP/1.1\r\n');
  socket.write('Connection: keep-alive\r\n');
  socket.write('Host: localhost\r\n');
  socket.write('Content-Type: text/plain\r\n');
  socket.write(`Content-Length: ${bodySent.length}\r\n\r\n`);
  socket.write(`${bodySent}\r\n`);
  socket.write('\r\n\r\n');
}

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  let body = '';
  req.on('data', (data) => {
    body += data;
  });

  req.on('end', () => {
    if (req.method === 'POST') {
      assert.strictEqual(bodySent, body);
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.write('Hello World!');
    res.end();
  });
});

server.listen(0, common.mustCall((res?: IncomingMessage) => {
  assert.strictEqual(server.maxRequestsPerSocket, 0);

  const socket = new net.Socket();

  socket.on('end', common.mustCall(() => {
    server.close();
  }));

  socket.on('ready', common.mustCall(() => {
    writeRequest(socket);
    writeRequest(socket);
    writeRequest(socket);
    writeRequest(socket);
  }));

  let buffer = '';

  socket.on('data', (data) => {
    buffer += data;

    const responseParts = buffer.trim().split('\r\n\r\n');

    if (responseParts.length === 8) {
      assertResponse(responseParts[0], responseParts[1]);
      assertResponse(responseParts[2], responseParts[3]);
      assertResponse(responseParts[4], responseParts[5]);
      assertResponse(responseParts[6], responseParts[7]);

      socket.end();
    }
  });

  socket.connect({ port: (server.address() as AddressInfo).port });
}));
