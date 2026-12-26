// Port of test/parallel/test-http-readable-data-event.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
const helloWorld = 'Hello World!';
const helloAgainLater = 'Hello again later!';

let next: (() => void) | null = null;

const server: import("native:http").Server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200, {
    'Content-Length': `${(helloWorld.length + helloAgainLater.length)}`
  });

  // We need to make sure the data is flushed
  // before writing again
  next = () => {
    res.end(helloAgainLater);
    next = () => { };
  };

  res.write(helloWorld);
}).listen(0, function() {
  const opts = {
    hostname: 'localhost',
    port: (server.address() as AddressInfo).port,
    path: '/'
  };

  const expectedData = [helloWorld, helloAgainLater];
  const expectedRead = [helloWorld, null, helloAgainLater, null, null];

  const req = http.request(opts, (res: IncomingMessage) => {
    res.on('error', common.mustNotCall());

    res.on('readable', common.mustCall(() => {
      let data;

      do {
        data = res.read();
        assert.strictEqual(data, expectedRead.shift());
        next!();
      } while (data !== null);
    }, 3));

    res.setEncoding('utf8');
    res.on('data', common.mustCall((data: string) => {
      assert.strictEqual(data, expectedData.shift());
    }, 2));

    res.on('end', common.mustCall(() => {
      server.close();
    }));
  });

  req.end();
});
