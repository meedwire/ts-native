// Port of test/parallel/test-http-server-write-end-after-end.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import { setImmediate } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

const server = http.createServer(handle);

function handle(req: IncomingMessage, res: ServerResponse) {
  res.on('error', common.mustNotCall());

  res.write('hello');
  res.end();

  setImmediate(common.mustCall(() => {
    res.end('world');
    process.nextTick(() => {
      server.close();
    });
    res.write('world', common.mustCall((err) => {
      common.expectsError({
        code: 'ERR_STREAM_WRITE_AFTER_END',
        name: 'Error'
      })(err);
      server.close();
    }));
  }));
}

server.listen(0, common.mustCall(() => {
  http.get(`http://localhost:${(server.address() as AddressInfo).port}`);
}));
