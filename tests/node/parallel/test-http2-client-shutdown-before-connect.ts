// Port of test/parallel/test-http2-client-shutdown-before-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import h2 from "native:http2";

const server = h2.createServer();

// We use the lower-level API here
server.on('stream', common.mustNotCall());

server.listen(0, common.mustCall(() => {
  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.close(common.mustCall(() => server.close()));
}));
