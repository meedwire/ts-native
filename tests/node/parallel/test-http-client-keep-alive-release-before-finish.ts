// Port of test/parallel/test-http-client-keep-alive-release-before-finish.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

const server: import("native:http").Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.end();
}).listen(0, common.mustCall(() => {
  const agent = new http.Agent({
    maxSockets: 1,
    keepAlive: true
  });

  const port = (server.address() as AddressInfo).port;

  const post = http.request({
    agent,
    method: 'POST',
    port,
  }, common.mustCall((res: IncomingMessage) => {
    res.resume();
  }));

  // What happens here is that the server `end`s the response before we send
  // `something`, and the client thought that this is a green light for sending
  // next GET request
  post.write(Buffer.alloc(16 * 1024, 'X'));
  setTimeout(() => {
    post.end('something');
  }, 100);

  http.request({
    agent,
    method: 'GET',
    port,
  }, common.mustCall((res: IncomingMessage) => {
    server.close();
    res.connection.end();
  })).end();
}));
