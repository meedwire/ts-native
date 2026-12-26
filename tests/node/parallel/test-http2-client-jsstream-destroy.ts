// Port of test/parallel/test-http2-client-jsstream-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: JSSocket declares its `socket` field and annotates the _write/_read parameters (Node leaves them untyped).
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import h2 from "native:http2";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";
import { Duplex } from "native:stream";
import type { StreamChunk, StreamCallback } from "native:stream";
import type { BufferEncoding } from "native:buffer";

const server = h2.createSecureServer({
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem')
});

class JSSocket extends Duplex {
  socket: Socket;

  constructor(socket: Socket) {
    super({ emitClose: true });
    socket.on('close', () => this.destroy());
    socket.on('data', (data) => this.push(data));
    this.socket = socket;
  }

  _write(data: StreamChunk, encoding: BufferEncoding, callback: StreamCallback) {
    this.socket.write(data, encoding, callback);
  }

  _read(size: number) {
  }

  _final(cb: () => void) {
    cb();
  }
}

server.listen(0, common.mustCall(function(this: import("native:net").Server) {
  const socket: import("native:tls").TLSSocket = tls.connect({
    rejectUnauthorized: false,
    host: 'localhost',
    port: (this.address() as AddressInfo).port,
    ALPNProtocols: ['h2']
  }, () => {
    const proxy = new JSSocket(socket);
    const client = h2.connect(`https://localhost:${(this.address() as AddressInfo).port}`, {
      createConnection: () => proxy
    });
    const req = client.request();

    server.on('request', () => {
      socket.destroy();
    });

    req.on('close', common.mustCall(() => {
      client.close();
      server.close();
    }));
  });
}));
