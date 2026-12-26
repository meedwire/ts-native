// Port of test/parallel/test-http-response-cork.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import type { StreamCallback } from "native:stream";
import type { BufferEncoding } from "native:buffer";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  let corked = false;
  // Socket#write is one method behind its two overloads (Node's `write(data, encoding, cb)`).
  interface SocketWriteMethod {
    write(this: Socket, data: string | Uint8Array, encoding?: BufferEncoding | StreamCallback, cb?: StreamCallback): boolean;
  }
  type SocketWrite = SocketWriteMethod["write"];
  const originalWrite: SocketWrite = res.socket!.write;
  res.socket!.write = common.mustCall(function(this: Socket, ...args: Parameters<SocketWrite>) {
    assert.strictEqual(corked, false);
    return originalWrite.call(res.socket!, ...args);
  }, 5);
  corked = true;
  res.cork();
  assert.strictEqual(res.writableCorked, res.socket!.writableCorked);
  res.cork();
  assert.strictEqual(res.writableCorked, res.socket!.writableCorked);
  res.writeHead(200, { 'a-header': 'a-header-value' });
  res.uncork();
  assert.strictEqual(res.writableCorked, res.socket!.writableCorked);
  corked = false;
  res.end('asd');
  assert.strictEqual(res.writableCorked, res.socket!.writableCorked);
});

server.listen(0, () => {
  http.get({ port: (server.address() as AddressInfo).port }, (res: IncomingMessage) => {
    res.on('data', common.mustCall());
    res.on('end', common.mustCall(() => {
      server.close();
    }));
  });
});
