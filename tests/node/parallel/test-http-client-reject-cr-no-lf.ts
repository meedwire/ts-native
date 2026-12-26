// Port of test/parallel/test-http-client-reject-cr-no-lf.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
import assert from "native:assert";

const reqstr = 'HTTP/1.1 200 OK\r\n' +
               'Foo: Bar\r' +
               'Content-Length: 1\r\n\r\n';

const server = net.createServer((socket: Socket) => {
  socket.write(reqstr);
});

server.listen(0, () => {
  // The callback should not be called because the server is sending a
  // header field that ends only in \r with no following \n
  const req = http.get({ port: (server.address() as AddressInfo).port }, common.mustNotCall());
  req.on('error', common.mustCall((err) => {
    assert.match(err.message, /^Parse Error/);
    assert.strictEqual(err.code, 'HPE_LF_EXPECTED');
    server.close();
  }));
});
