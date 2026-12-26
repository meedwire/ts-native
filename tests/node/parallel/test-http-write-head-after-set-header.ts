// Port of test/parallel/test-http-write-head-after-set-header.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import Countdown from "../common/countdown.ts";
import assert from "native:assert";
import { createServer, request } from "native:http";

const server = createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  if (req.url!.includes('setHeader')) {
    res.setHeader('set-val', 'abc');
  }

  res.writeHead(200, [
    'array-val', '1',
    'array-val', '2',
  ]);

  res.end();
}, 2));

const countdown = new Countdown(2, () => server.close());

server.listen(0, common.mustCall(() => {
  request({
    port: (server.address() as AddressInfo).port
  }, common.mustCall((res: IncomingMessage) => {
    assert.deepStrictEqual(res.rawHeaders.slice(0, 4), [
      'array-val', '1',
      'array-val', '2',
    ]);

    countdown.dec();
  })).end();

  request({
    port: (server.address() as AddressInfo).port,
    path: '/?setHeader'
  }, common.mustCall((res: IncomingMessage) => {
    assert.deepStrictEqual(res.rawHeaders.slice(0, 6), [
      'set-val', 'abc',
      'array-val', '1',
      'array-val', '2',
    ]);

    countdown.dec();
  })).end();
}));
