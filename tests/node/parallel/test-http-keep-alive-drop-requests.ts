// Port of test/parallel/test-http-keep-alive-drop-requests.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
import assert from "native:assert";

function request(socket: Socket) {
  socket.write('GET / HTTP/1.1\r\n');
  socket.write('Connection: keep-alive\r\n');
  socket.write('Host: localhost\r\n');
  socket.write('\r\n\r\n');
}

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('ok');
}));

server.on('dropRequest', common.mustCall((request, socket) => {
  assert.strictEqual(request instanceof http.IncomingMessage, true);
  assert.strictEqual(socket instanceof net.Socket, true);
  server.close();
}));

server.listen(0, common.mustCall(() => {
  const socket = net.connect((server.address() as AddressInfo).port);
  socket.on('connect', common.mustCall(() => {
    request(socket);
    request(socket);
  }));
  socket.on('data', common.mustCallAtLeast());
  socket.on('close', common.mustCall());
}));

server.maxRequestsPerSocket = 1;
