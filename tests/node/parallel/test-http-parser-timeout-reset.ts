// Port of test/parallel/test-http-parser-timeout-reset.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: process.binding (internal bindings).
import process from "native:process";
import { setTimeout, setImmediate } from "native:timers";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

import net from "native:net";
const { HTTPParser } = process.binding('http_parser');

const server: import("native:net").Server = net.createServer((socket: Socket) => {
  socket.write('HTTP/1.1 200 OK\r\n');
  socket.write('Transfer-Encoding: chunked\r\n\r\n');
  setTimeout(() => {
    socket.write('1\r\n');
    socket.write('\n\r\n');
    setTimeout(() => {
      socket.write('1\r\n');
      socket.write('\n\r\n');
      setImmediate(() => {
        socket.destroy();
        server.close();
      });
    }, 500);
  }, 500);
}).listen(0, () => {
  const socket = net.connect((server.address() as AddressInfo).port);
  const parser = new HTTPParser(HTTPParser.RESPONSE, false);
  parser.initialize(
    HTTPParser.RESPONSE,
    {},
    0,
    0,
  );

  parser[HTTPParser.kOnTimeout] = common.mustNotCall();

  parser[HTTPParser.kOnHeaders] = common.mustNotCall();

  parser[HTTPParser.kOnExecute] = common.mustCallAtLeast(3);

  parser[HTTPParser.kOnHeadersComplete] = common.mustCall();

  parser[HTTPParser.kOnBody] = common.mustCall(2);

  parser[HTTPParser.kOnMessageComplete] = common.mustNotCall();

  parser.consume(socket._handle);
});
