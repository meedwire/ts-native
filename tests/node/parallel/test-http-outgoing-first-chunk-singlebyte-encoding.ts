// Port of test/parallel/test-http-outgoing-first-chunk-singlebyte-encoding.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// Regression test for https://github.com/nodejs/node/issues/11788.

import assert from "native:assert";
import http from "native:http";
import net from "native:net";

for (const enc of ['utf8', 'utf16le', 'latin1', 'UTF-8'] as const) {
  const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('content-type', `text/plain; charset=${enc}`);
    res.write('helloworld', enc);
    res.end();
  })).listen(0);

  server.on('listening', common.mustCall(() => {
    const buffers: Buffer[] = [];
    const socket = net.connect((server.address() as AddressInfo).port);
    socket.write('GET / HTTP/1.0\r\n\r\n');
    socket.on('data', (data: Buffer) => buffers.push(data));
    socket.on('end', common.mustCall(() => {
      const received = Buffer.concat(buffers);
      const headerEnd = received.indexOf('\r\n\r\n', 'utf8');
      assert.notStrictEqual(headerEnd, -1);

      const header = received.toString('utf8', 0, headerEnd).split('\r\n');
      const body = received.toString(enc, headerEnd + 4);

      assert.strictEqual(header[0], 'HTTP/1.1 200 OK');
      assert.strictEqual(header[1], `content-type: text/plain; charset=${enc}`);
      assert.strictEqual(body, 'helloworld');
      server.close();
    }));
  }));
}
