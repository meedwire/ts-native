// Port of test/parallel/test-http-pipeline-requests-connection-leak.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import "../common/index.ts";
import Countdown from "../common/countdown.ts";

// This test ensures Node.js doesn't behave erratically when receiving pipelined
// requests
// https://github.com/nodejs/node/issues/3332

import http from "native:http";
import net from "native:net";

const big = Buffer.alloc(16 * 1024, 'A');

const COUNT = 1e4;

const countdown = new Countdown(COUNT, () => {
  server.close();
  client.end();
});

let client: Socket;
const server = http
  .createServer(function(req: IncomingMessage, res: ServerResponse) {
    res.end(big, function() {
      countdown.dec();
    });
  })
  .listen(0, function(this: import("native:http").Server) {
    const req = 'GET / HTTP/1.1\r\nHost: example.com\r\n\r\n'.repeat(COUNT);
    client = net.connect((this.address() as AddressInfo).port, function() {
      client.write(req);
    });
    client.resume();
  });
