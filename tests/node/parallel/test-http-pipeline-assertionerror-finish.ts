// Port of test/parallel/test-http-pipeline-assertionerror-finish.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that Node.js doesn't crash with an AssertionError at
// `ServerResponse.resOnFinish` because of an out-of-order 'finish' bug in
// pipelining.
// https://github.com/nodejs/node/issues/2639

import http from "native:http";
import net from "native:net";

const COUNT = 10;

const server: import("native:http").Server = http
  .createServer(
    common.mustCall((req: IncomingMessage, res: ServerResponse) => {
      // Close the server, we have only one TCP connection anyway
      server.close();
      res.writeHead(200);
      res.write('data');

      setTimeout(function() {
        res.end();
      }, (Math.random() * 100) | 0);
    }, COUNT)
  )
  .listen(0, function(this: import("native:http").Server) {
    const s = net.connect((this.address() as AddressInfo).port);

    const big = 'GET / HTTP/1.1\r\nHost: example.com\r\n\r\n'.repeat(COUNT);

    s.write(big);
    s.resume();
  });
