// Port of test/parallel/test-http2-server-startup.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Tests the basic operation of creating a plaintext or TLS
// HTTP2 server. The server does not do anything at this point
// other than start listening.
import { setTimeout } from "native:timers";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as commonFixtures from "../common/fixtures.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
import tls from "native:tls";
import net from "native:net";

const options = {
  key: commonFixtures.readKey('agent2-key.pem'),
  cert: commonFixtures.readKey('agent2-cert.pem')
};

// There should not be any throws.
const serverTLS = http2.createSecureServer(options, () => {});
serverTLS.listen(0, common.mustCall(() => serverTLS.close()));

// There should not be an error event reported either.
serverTLS.on('error', common.mustNotCall());

const server = http2.createServer(options, common.mustNotCall());
server.listen(0, common.mustCall(() => server.close()));

// There should not be an error event reported either.
server.on('error', common.mustNotCall());

// Test the plaintext server socket timeout.
{
  let client: Socket;
  const server = http2.createServer();
  server.on('timeout', common.mustCall(() => {
    server.close();
    if (client)
      client.end();
  }));
  server.setTimeout(common.platformTimeout(1000), common.mustCall());
  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    client = net.connect(port, common.mustCall());
  }));
}

// Test that `http2.createServer()` supports `net.Server` options.
{
  const server = http2.createServer({ allowHalfOpen: true });

  server.on('connection', common.mustCall((socket: Socket) => {
    assert.strictEqual(socket.allowHalfOpen, true);
    socket.end();
    server.close();
  }));

  assert.strictEqual(server.allowHalfOpen, true);

  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const socket = net.connect(port, common.mustCall());
    socket.resume();
  }));
}

// Test the secure server socket timeout.
{
  let client: { end: () => void; };
  const server = http2.createSecureServer(options);
  server.on('timeout', common.mustCall(() => {
    server.close();
    if (client)
      client.end();
  }));
  server.setTimeout(common.platformTimeout(1000), common.mustCall());
  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    client = tls.connect({
      port: port,
      rejectUnauthorized: false,
      ALPNProtocols: ['h2']
    }, common.mustCall());
  }));
}

// Test that `http2.createSecureServer()` supports `net.Server` options.
{
  const server = http2.createSecureServer({
    allowHalfOpen: true,
    ...options
  });

  server.on('secureConnection', common.mustCall((socket: Socket) => {
    assert.strictEqual(socket.allowHalfOpen, true);
    socket.end();
    server.close();
  }));

  assert.strictEqual(server.allowHalfOpen, true);

  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;
    const socket = tls.connect({
      port: port,
      rejectUnauthorized: false,
      ALPNProtocols: ['h2']
    }, common.mustCall());
    socket.resume();
  }));
}
