// Port of test/parallel/test-http2-unbound-socket-proxy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setImmediate } from "native:timers";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import net from "native:net";

const server = http2.createServer();
server.on('stream', common.mustCall((stream) => {
  stream.respond();
  stream.end('ok');
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const socket = client.socket;
  const req = client.request();
  req.resume();
  req.on('close', common.mustCall(() => {
    client.close();
    server.close();

    // Tests to make sure accessing the socket proxy fails with an
    // informative error.
    setImmediate(common.mustCall(() => {
      assert.throws(() => {
        socket.example; // eslint-disable-line no-unused-expressions
      }, {
        code: 'ERR_HTTP2_SOCKET_UNBOUND'
      });
      assert.throws(() => {
        socket.example = 1;
      }, {
        code: 'ERR_HTTP2_SOCKET_UNBOUND'
      });
      assert.throws(() => {
        // eslint-disable-next-line no-unused-expressions
        socket instanceof net.Socket;
      }, {
        code: 'ERR_HTTP2_SOCKET_UNBOUND'
      });
    }));
  }));
}));
