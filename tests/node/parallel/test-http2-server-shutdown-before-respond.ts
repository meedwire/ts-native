// Port of test/parallel/test-http2-server-shutdown-before-respond.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import h2 from "native:http2";

const server = h2.createServer();

// We use the lower-level API here
server.on('stream', common.mustCall(onStream));

function onStream(stream: { session: { goaway: (arg0: number) => void; }; respond: () => void; end: (arg0: string) => void; }, headers: undefined, flags: undefined) {
  stream.session.goaway(1);
  stream.respond();
  stream.end('data');
}

server.listen(0);

server.on('listening', common.mustCall(() => {
  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  client.on('goaway', common.mustCall());
  client.on('error', common.expectsError({
    code: 'ERR_HTTP2_SESSION_ERROR'
  }));

  const req = client.request();
  req.on('error', common.expectsError({
    code: 'ERR_HTTP2_SESSION_ERROR'
  }));
  req.resume();
  req.on('data', common.mustNotCall());
  req.on('end', common.mustNotCall());
  req.on('close', common.mustCall(() => server.close()));
}));
