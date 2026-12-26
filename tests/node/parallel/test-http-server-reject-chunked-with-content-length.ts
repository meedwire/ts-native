// Port of test/parallel/test-http-server-reject-chunked-with-content-length.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";
import assert from "native:assert";

const reqstr = 'POST / HTTP/1.1\r\n' +
               'Content-Length: 1\r\n' +
               'Transfer-Encoding: chunked\r\n\r\n';

const server = http.createServer(common.mustNotCall());
server.on('clientError', common.mustCall((err) => {
  assert.match(err.message, /^Parse Error/);
  assert.strictEqual(err.code, 'HPE_INVALID_TRANSFER_ENCODING');
  server.close();
}));
server.listen(0, () => {
  const client: import("native:net").Socket = net.connect({ port: (server.address() as AddressInfo).port }, () => {
    client.write(reqstr);
    client.end();
  });
  client.on('data', (data) => {
    // Should not get to this point because the server should simply
    // close the connection without returning any data.
    assert.fail('no data should be returned by the server');
  });
  client.on('end', common.mustCall());
});
