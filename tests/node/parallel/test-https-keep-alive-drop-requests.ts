// Port of test/parallel/test-https-keep-alive-drop-requests.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import https from "native:https";
import http from "native:http";
import net from "native:net";
import assert from "native:assert";
import tls from "native:tls";
import { readKey } from "../common/fixtures.ts";

function request(socket: Socket) {
  socket.write('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n\r\n');
}

// https options
const httpsOptions = {
  key: readKey('agent1-key.pem'),
  cert: readKey('agent1-cert.pem')
};

const server = https.createServer(httpsOptions, common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.end('ok');
}));

server.on('dropRequest', common.mustCall((request, socket) => {
  assert.strictEqual(request instanceof http.IncomingMessage, true);
  assert.strictEqual(socket instanceof net.Socket, true);
  server.close();
}));

server.listen(0, common.mustCall(() => {
  const socket = tls.connect(
    (server.address() as AddressInfo).port,
    {
      rejectUnauthorized: false
    },
    common.mustCall(() => {
      request(socket);
      request(socket);
      socket.on('error', common.mustNotCall());
      socket.on('data', common.mustCallAtLeast());
      socket.on('close', common.mustCall());
    })
  );
}));

server.maxRequestsPerSocket = 1;
