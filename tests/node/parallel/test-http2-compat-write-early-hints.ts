// Port of test/parallel/test-http2-compat-write-early-hints.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import __node_util from "native:util";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
const debug = __node_util.debuglog('test');

const testResBody = 'response content';

{
  // Happy flow - string argument

  const server = http2.createServer();

  server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    debug('Server sending early hints...');
    res.writeEarlyHints({
      link: '</styles.css>; rel=preload; as=style'
    });

    debug('Server sending full response...');
    res.end(testResBody);
  }));

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request();

    debug('Client sending request...');

    req.on('headers', common.mustCall((headers) => {
      assert.notStrictEqual(headers, undefined);
      assert.strictEqual(headers[':status'], 103);
      assert.strictEqual(headers.link, '</styles.css>; rel=preload; as=style');
    }));

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers[':status'], 200);
    }));

    let data = '';
    req.on('data', common.mustCallAtLeast((d) => data += d));

    req.on('end', common.mustCall(() => {
      debug('Got full response.');
      assert.strictEqual(data, testResBody);
      client.close();
      server.close();
    }));
  }));
}

{
  // Happy flow - array argument

  const server = http2.createServer();

  server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    debug('Server sending early hints...');
    res.writeEarlyHints({
      link: [
        '</styles.css>; rel=preload; as=style',
        '</scripts.js>; rel=preload; as=script',
      ]
    });

    debug('Server sending full response...');
    res.end(testResBody);
  }));

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request();

    debug('Client sending request...');

    req.on('headers', common.mustCall((headers) => {
      assert.notStrictEqual(headers, undefined);
      assert.strictEqual(headers[':status'], 103);
      assert.strictEqual(
        headers.link,
        '</styles.css>; rel=preload; as=style, </scripts.js>; rel=preload; as=script'
      );
    }));

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers[':status'], 200);
    }));

    let data = '';
    req.on('data', common.mustCallAtLeast((d) => data += d));

    req.on('end', common.mustCall(() => {
      debug('Got full response.');
      assert.strictEqual(data, testResBody);
      client.close();
      server.close();
    }));
  }));
}

{
  // Happy flow - empty array

  const server = http2.createServer();

  server.on('request', common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    debug('Server sending early hints...');
    res.writeEarlyHints({
      link: []
    });

    debug('Server sending full response...');
    res.end(testResBody);
  }));

  server.listen(0);

  server.on('listening', common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
    const req = client.request();

    debug('Client sending request...');

    req.on('headers', common.mustNotCall());

    req.on('response', common.mustCall((headers) => {
      assert.strictEqual(headers[':status'], 200);
    }));

    let data = '';
    req.on('data', common.mustCallAtLeast((d) => data += d));

    req.on('end', common.mustCall(() => {
      debug('Got full response.');
      assert.strictEqual(data, testResBody);
      client.close();
      server.close();
    }));
  }));
}
