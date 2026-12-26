// Port of test/parallel/test-http2-socket-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import net from "native:net";
import h2 from "native:http2";

const tlsOptions = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  ALPNProtocols: ['h2']
};

// Create a net server that upgrades sockets to HTTP/2 manually, handles the
// request, and then shuts down via a short socket timeout and a longer H2 session
// timeout. This is an unconventional way to shut down a session (the underlying
// socket closing first) but it should work - critically, it shouldn't segfault
// (as it did until Node v20.5.1).

let serverRawSocket: Socket;
let serverH2Session: { close: () => void; };

const netServer = net.createServer((socket: Socket) => {
  serverRawSocket = socket;
  h2Server.emit('connection', socket);
});

const h2Server = h2.createSecureServer(tlsOptions, (req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.writeHead(200);
  res.end();
});

h2Server.on('session', (session) => {
  serverH2Session = session;
});

netServer.listen(0, common.mustCall(() => {
  const proxyClient = h2.connect(`https://localhost:${(netServer.address() as AddressInfo).port}`, {
    rejectUnauthorized: false
  });

  proxyClient.on('error', () => {});
  proxyClient.on('close', common.mustCall(() => {
    netServer.close();
  }));

  const req = proxyClient.request({
    ':method': 'GET',
    ':path': '/'
  });

  req.on('error', () => {});
  req.on('response', common.mustCall((response) => {
    assert.strictEqual(response[':status'], 200);

    // Asynchronously shut down the server's connections after the response,
    // but not in the order it typically expects:
    setTimeout(() => {
      serverRawSocket.destroy();

      setTimeout(() => {
        serverH2Session.close();
      }, 10);
    }, 10);
  }));
}));
