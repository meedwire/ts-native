// Port of test/parallel/test-http2-no-wanttrailers-listener.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a listener's this is its emitter (Node calls it so).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import h2 from "native:http2";

const server = h2.createServer();

// We use the lower-level API here
server.on('stream', common.mustCall(onStream));

function onStream(stream: { respond: (arg0: undefined, arg1: { waitForTrailers: boolean; }) => void; end: (arg0: string) => void; }, headers: undefined, flags: undefined) {
  stream.respond(undefined, { waitForTrailers: true });
  // There is no wantTrailers handler so this should close naturally
  // without hanging. If the test completes without timing out, then
  // it passes.
  stream.end('ok');
}

server.listen(0);

server.on('listening', common.mustCall(function(this: import("native:http2").Http2Server) {
  const client = h2.connect(`http://localhost:${(this.address() as AddressInfo).port}`);
  const req = client.request();
  req.resume();
  req.on('trailers', common.mustNotCall());
  req.on('close', common.mustCall(() => {
    server.close();
    client.close();
  }));
}));
