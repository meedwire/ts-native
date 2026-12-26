// Port of test/parallel/test-http-response-writehead-returns-this.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200, { 'a-header': 'a-header-value' }).end('abc');
});

server.listen(0, () => {
  http.get({ port: (server.address() as AddressInfo).port }, (res: IncomingMessage) => {
    assert.strictEqual(res.headers['a-header'], 'a-header-value');

    const chunks: Buffer[] = [];

    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => {
      assert.strictEqual(Buffer.concat(chunks).toString(), 'abc');
      server.close();
    });
  });
});
