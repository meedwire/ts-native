// Port of test/parallel/test-http-client-input-function.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

{
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200);
    res.end('hello world');
  })).listen(0, '127.0.0.1');

  server.on('listening', common.mustCall(() => {
    // @ts-expect-error: the server's AddressInfo as the request options, as in the Node test
    const req = new http.ClientRequest(server.address(), common.mustCall((response: IncomingMessage) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
      });

      response.on('end', common.mustCall(() => {
        assert.strictEqual(body, 'hello world');
        server.close();
      }));
    }));

    req.end();
  }));
}
