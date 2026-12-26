// Port of test/parallel/test-tls-socket-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setImmediate } from "native:timers";
import type { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import net from "native:net";
import Countdown from "../common/countdown.ts";
import * as fixtures from "../common/fixtures.ts";

const key = fixtures.readKey('agent2-key.pem');
const cert = fixtures.readKey('agent2-cert.pem');

let serverTlsSocket: Socket;
const tlsServer = tls.createServer({ cert, key }, (socket: Socket) => {
  serverTlsSocket = socket;
  socket.on('data', (chunk) => {
    assert.strictEqual(chunk[0], 46);
    socket.write('.');
  });
  socket.on('close', dec);
});

// A plain net server, that manually passes connections to the TLS
// server to be upgraded.
let netSocket: Socket;
let netSocketCloseEmitted = false;
const netServer: import("native:net").Server = net.createServer((socket: Socket) => {
  netSocket = socket;
  tlsServer.emit('connection', socket);
  socket.on('close', common.mustCall(() => {
    netSocketCloseEmitted = true;
    assert.strictEqual(serverTlsSocket.destroyed, true);
  }));
}).listen(0, common.mustCall(() => {
  connectClient(netServer);
}));

const countdown = new Countdown(2, () => {
  netServer.close();
});

// A client that connects, sends one message, and closes the raw connection:
function connectClient(server: import("native:net").Server) {
  const clientTlsSocket = tls.connect({
    host: 'localhost',
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false
  });

  clientTlsSocket.write('.');

  clientTlsSocket.on('data', (chunk: Buffer) => {
    assert.strictEqual(chunk[0], 46);

    netSocket.destroy();
    assert.strictEqual(netSocket.destroyed, true);

    setImmediate(() => {
      // Close callbacks are executed after `setImmediate()` callbacks.
      assert.strictEqual(netSocketCloseEmitted, false);
      assert.strictEqual(serverTlsSocket.destroyed, false);
    });
  });

  clientTlsSocket.on('close', dec);
}

function dec() {
  countdown.dec();
}
