// Port of test/parallel/test-http-unix-socket-keep-alive.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => res.end());

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

server.listen(common.PIPE, common.mustCall(() =>
  asyncLoop(makeKeepAliveRequest, 10, common.mustCall(() =>
    server.getConnections(common.mustSucceed((conns) => {
      assert.strictEqual(conns, 1);
      server.close();
    }))
  ))
));

function asyncLoop(fn: { (cb: (this: IncomingMessage) => void): void; (arg0: { (): void; (): void; }): void; }, times: number, cb: { (this: unknown): void | undefined; (): void; }) {
  fn(function handler() {
    if (--times) {
      setTimeout(() => fn(handler), common.platformTimeout(10));
    } else {
      cb();
    }
  });
}

function makeKeepAliveRequest(cb: (this: IncomingMessage) => void) {
  http.get({
    socketPath: common.PIPE,
    headers: { connection: 'keep-alive' }
  }, (res: IncomingMessage) => res.on('data', common.mustNotCall())
    .on('error', assert.fail)
    .on('end', cb)
  );
}
