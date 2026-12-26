// Port of test/parallel/test-http-server-reject-cr-no-lf.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import http from "native:http";
import assert from "native:assert";

const str = 'GET / HTTP/1.1\r\n' +
            'Dummy: Header\r' +
            'Content-Length: 1\r\n' +
            '\r\n';


const server = http.createServer(common.mustNotCall());
server.on('clientError', common.mustCall((err) => {
  assert.match(err.message, /^Parse Error/);
  assert.strictEqual(err.code, 'HPE_LF_EXPECTED');
  server.close();
}));
server.listen(0, () => {
  const client: import("native:net").Socket = net.connect({ port: (server.address() as AddressInfo).port }, () => {
    client.on('data', common.mustNotCall());
    client.on('end', common.mustCall(() => {
      server.close();
    }));
    client.write(str);
    client.end();
  });
});
