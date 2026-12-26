// Port of test/parallel/test-http-set-header-chain.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";
const expected = {
  '__proto__': null,
  'testheader1': 'foo',
  'testheader2': 'bar',
  'testheader3': 'xyz'
};
const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  let retval = res.setHeader('testheader1', 'foo');

  // Test that the setHeader returns the same response object.
  assert.strictEqual(retval, res);

  retval = res.setHeader('testheader2', 'bar').setHeader('testheader3', 'xyz');
  // Test that chaining works for setHeader.
  assert.deepStrictEqual(res.getHeaders(), expected);
  res.end('ok');
}));
server.listen(0, () => {
  http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {
    res.on('data', () => {});
    res.on('end', common.mustCall(() => {
      server.close();
    }));
  }));
});
