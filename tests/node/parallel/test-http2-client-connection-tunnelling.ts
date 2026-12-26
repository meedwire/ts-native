// Port of test/parallel/test-http2-client-connection-tunnelling.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import net from "native:net";
import tls from "native:tls";
import h2 from "native:http2";

// This test sets up an H2 proxy server, and tunnels a request over one of its streams
// back to itself, via TLS, and then closes the TLS connection. On some Node versions
// (v18 & v20 up to 20.5.1) the resulting JS Stream Socket fails to shutdown correctly
// in this case, and crashes due to a null pointer in finishShutdown.

const tlsOptions = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  ALPNProtocols: ['h2']
};

const netServer = net.createServer((socket: Socket) => {
  socket.allowHalfOpen = false;
  // ^ This allows us to trigger this reliably, but it's not strictly required
  // for the bug and crash to happen, skipping this just fails elsewhere later.

  h2Server.emit('connection', socket);
});

const h2Server = h2.createSecureServer(tlsOptions, (req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.writeHead(200);
  res.end();
});

h2Server.on('connect', (req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.writeHead(200, {});
  netServer.emit('connection', res.stream);
});

netServer.listen(0, common.mustCall(() => {
  const proxyClient = h2.connect(`https://localhost:${(netServer.address() as AddressInfo).port}`, {
    rejectUnauthorized: false
  });

  const proxyReq = proxyClient.request({
    ':method': 'CONNECT',
    ':authority': 'example.com:443'
  });

  proxyReq.on('response', common.mustCall((response) => {
    assert.strictEqual(response[':status'], 200);

    // Create a TLS socket within the tunnel, and start sending a request:
    const tlsSocket = tls.connect({
      socket: proxyReq,
      ALPNProtocols: ['h2'],
      rejectUnauthorized: false
    });

    proxyReq.on('close', common.mustCall(() => {
      proxyClient.close();
      netServer.close();
    }));

    // Forcibly kill the TLS socket
    tlsSocket.destroy();

    // This results in an async error in affected Node versions, before the 'close' event
  }));
}));
