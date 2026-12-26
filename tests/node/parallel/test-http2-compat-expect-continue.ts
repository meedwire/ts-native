// Port of test/parallel/test-http2-compat-expect-continue.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

{
  const testResBody = 'other stuff!\n';

  // Checks the full 100-continue flow from client sending 'expect: 100-continue'
  // through server receiving it, sending back :status 100, writing the rest of
  // the request to finally the client receiving to.

  const server = http2.createServer();

  let sentResponse = false;

  server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end(testResBody);
    sentResponse = true;
  }));

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    let body = '';

    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request({
      ':method': 'POST',
      'expect': '100-continue'
    });

    let gotContinue = false;
    req.on('continue', common.mustCall(() => {
      gotContinue = true;
    }));

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(gotContinue, true);
      assert.strictEqual(sentResponse, true);
      assert.strictEqual(headers[':status'], 200);
      req.end();
    }));

    req.setEncoding('utf8');
    req.on('data', common.mustCall((chunk: string) => { body += chunk; }));
    req.on('end', common.mustCall(() => {
      assert.strictEqual(body, testResBody);
      client.close();
      server.close();
    }));
  }));
}

{
  // Checks the full 100-continue flow from client sending 'expect: 100-continue'
  // through server receiving it and ending the request.

  const server = http2.createServer();

  server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.end();
  }));

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request({
      ':path': '/',
      'expect': '100-continue'
    });

    let gotContinue = false;
    req.on('continue', common.mustCall(() => {
      gotContinue = true;
    }));

    let gotResponse = false;
    req.on('response', common.mustCall(() => {
      gotResponse = true;
    }));

    req.setEncoding('utf8');
    req.on('end', common.mustCall(() => {
      assert.strictEqual(gotContinue, true);
      assert.strictEqual(gotResponse, true);
      client.close();
      server.close();
    }));
  }));
}
