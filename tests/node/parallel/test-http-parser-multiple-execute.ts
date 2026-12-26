// Port of test/parallel/test-http-parser-multiple-execute.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the fake connection is a Duplex; its write gets the request bytes as a Buffer.
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import { request } from "native:http";
import { Duplex } from "native:stream";
import type { Buffer, BufferEncoding } from "native:buffer";

let socket: Duplex;

function createConnection(...args: unknown[]) {
  socket = new Duplex({
    read() {},
    write(chunk: Buffer, encoding: BufferEncoding, callback: () => void) {
      if (chunk.toString().includes('\r\n\r\n')) {
        this.push('HTTP/1.1 100 Continue\r\n\r\n');
      }

      callback();
    }
  });

  return socket;
}

const req = request('http://localhost:8080', { createConnection });

req.on('information', common.mustCall(({ statusCode }) => {
  assert.strictEqual(statusCode, 100);
  socket.push('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n');
  socket.push(null);
}));

req.on('response', common.mustCall(({ statusCode }) => {
  assert.strictEqual(statusCode, 200);
}));

req.end();
