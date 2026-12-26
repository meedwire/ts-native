// Port of test/parallel/test-http-no-read-no-dump.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

let onPause: (() => void) | null = null;

const server: import("native:http").Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  if (req.method === 'GET')
    return res.end();

  res.writeHead(200);
  res.flushHeaders();

  req.on('close', common.mustCall(() => {
    req.on('end', common.mustNotCall());
  }));

  req.connection.on('pause', () => {
    res.end();
    onPause!();
  });
}).listen(0, common.mustCall(() => {
  const agent = new http.Agent({
    maxSockets: 1,
    keepAlive: true
  });

  const port = (server.address() as AddressInfo).port;

  const post: import("native:http").ClientRequest = http.request({
    agent,
    method: 'POST',
    port,
  }, common.mustCall((res: IncomingMessage) => {
    res.resume();

    post.write(Buffer.alloc(64 * 1024).fill('X'));
    onPause = () => {
      post.end('something');
    };
  }));

  // What happens here is that the server `end`s the response before we send
  // `something`, and the client thought that this is a green light for sending
  // next GET request
  post.write('initial');

  http.request({
    agent,
    method: 'GET',
    port,
  }, common.mustCall((res: IncomingMessage) => {
    server.close();
    res.connection.end();
  })).end();
}));
