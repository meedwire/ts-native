// Port of test/parallel/test-http2-priority-event.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

const server = h2.createServer();

// We use the lower-level API here
server.on('stream', common.mustCall(onStream));

function onPriority(stream: unknown, parent: unknown, weight: unknown, exclusive: unknown) {
  assert.strictEqual(stream, 1);
  assert.strictEqual(parent, 0);
  assert.strictEqual(weight, 1);
  assert.strictEqual(exclusive, false);
}

function onStream(stream: { priority: (arg0: { parent: number; weight: number; exclusive: boolean; }) => void; respond: (arg0: { 'content-type': string; ':status': number; }) => void; end: (arg0: string) => void; }, headers: undefined, flags: undefined) {
  stream.priority({
    parent: 0,
    weight: 1,
    exclusive: false
  });
  stream.respond({
    'content-type': 'text/html',
    ':status': 200
  });
  stream.end('hello world');
}

server.listen(0);

server.on('priority', common.mustCall(onPriority));

server.on('listening', common.mustCall(() => {

  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request({ ':path': '/' });

  client.on('connect', () => {
    req.priority({
      parent: 0,
      weight: 1,
      exclusive: false
    });
  });

  req.on('priority', common.mustCall(onPriority));

  req.on('response', common.mustCall());
  req.resume();
  req.on('end', common.mustCall(() => {
    server.close();
    client.close();
  }));
  req.end();

}));
