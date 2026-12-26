// Port of test/parallel/test-tls-buffersize.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import tls from "native:tls";

const iter = 10;

const server: import("native:tls").Server = tls.createServer({
  key: fixtures.readKey('agent2-key.pem'),
  cert: fixtures.readKey('agent2-cert.pem')
}, common.mustCall((socket: Socket) => {
  let str = '';
  socket.setEncoding('utf-8');
  socket.on('data', (chunk: string) => { str += chunk; });

  socket.on('end', common.mustCall(() => {
    assert.strictEqual(str, 'a'.repeat(iter - 1));
    server.close();
  }));
}));

server.listen(0, common.mustCall(() => {
  const client: import("native:tls").TLSSocket = tls.connect({
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false
  }, common.mustCall(() => {
    assert.strictEqual(client.bufferSize, 0);

    for (let i = 1; i < iter; i++) {
      client.write('a');
      assert.strictEqual(client.bufferSize, i);
    }

    client.on('finish', common.mustCall(() => {
      assert.strictEqual(client.bufferSize, 0);
    }));

    client.end();
  }));
}));
