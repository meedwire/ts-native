// Port of test/parallel/test-http-writable-true-after-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setImmediate } from "native:timers";
import "native:string";
import type { ClientRequest, IncomingMessage, Server, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import { get, createServer } from "native:http";

// res.writable should not be set to false after it has finished sending
// Ref: https://github.com/nodejs/node/issues/15029

let internal: Server;
let external: ClientRequest;

// Proxy server
const server: Server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  const listener = common.mustCall(() => {
    assert.strictEqual(res.writable, true);
  });

  // on CentOS 5, 'finish' is emitted
  res.on('finish', listener);
  // Everywhere else, 'close' is emitted
  res.on('close', listener);

  get(`http://127.0.0.1:${(internal.address() as AddressInfo).port}`, common.mustCall((inner) => {
    inner.pipe(res);
  }));
})).listen(0, () => {
  // Http server
  internal = createServer((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200);
    setImmediate(common.mustCall(() => {
      external.abort();
      res.end('Hello World\n');
    }));
  }).listen(0, () => {
    external = get(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    external.on('error', common.mustCall(() => {
      server.close();
      internal.close();
    }));
  });
});
