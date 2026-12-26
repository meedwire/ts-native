// Port of test/parallel/test-net-onread-static-buffer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `this` of the server callbacks and of the pausing onread callbacks (the socket), the empty arrays and the onread callback parameters are annotated (Node leaves them untyped).
import { setTimeout } from "native:timers";
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const message = Buffer.from('hello world');

// Test typical usage
net.createServer(common.mustCall(function(this: import("native:net").Server, socket: Socket) {
  this.close();
  socket.end(message);
})).listen(0, function(this: import("native:net").Server) {
  let received = 0;
  const buffers: Buffer[] = [];
  const sockBuf = Buffer.alloc(8);
  net.connect({
    port: (this.address() as AddressInfo).port,
    onread: {
      buffer: sockBuf,
      callback: function(nread, buf) {
        assert.strictEqual(buf, sockBuf);
        received += nread;
        buffers.push(Buffer.from(buf.slice(0, nread)));
      }
    }
  }).on('data', common.mustNotCall()).on('end', common.mustCall(() => {
    assert.strictEqual(received, message.length);
    assert.deepStrictEqual(Buffer.concat(buffers), message);
  }));
});

// Test Uint8Array support
net.createServer(common.mustCall(function(this: import("native:net").Server, socket: Socket) {
  this.close();
  socket.end(message);
})).listen(0, function(this: import("native:net").Server) {
  let received = 0;
  let incoming = new Uint8Array(0);
  const sockBuf = new Uint8Array(8);
  net.connect({
    port: (this.address() as AddressInfo).port,
    onread: {
      buffer: sockBuf,
      callback: function(nread, buf) {
        assert.strictEqual(buf, sockBuf);
        received += nread;
        const newIncoming = new Uint8Array(incoming.length + nread);
        newIncoming.set(incoming);
        newIncoming.set(buf.slice(0, nread), incoming.length);
        incoming = newIncoming;
      }
    }
  }).on('data', common.mustNotCall()).on('end', common.mustCall(() => {
    assert.strictEqual(received, message.length);
    assert.deepStrictEqual(incoming, new Uint8Array(message));
  }));
});

// Test Buffer callback usage
net.createServer(common.mustCall(function(this: import("native:net").Server, socket: Socket) {
  this.close();
  socket.end(message);
})).listen(0, function(this: import("native:net").Server) {
  let received = 0;
  const incoming: Buffer[] = [];
  const bufPool = [ Buffer.alloc(2), Buffer.alloc(2), Buffer.alloc(2) ];
  let bufPoolIdx = -1;
  let bufPoolUsage = 0;
  net.connect({
    port: (this.address() as AddressInfo).port,
    onread: {
      buffer: () => {
        ++bufPoolUsage;
        bufPoolIdx = (bufPoolIdx + 1) % bufPool.length;
        return bufPool[bufPoolIdx];
      },
      callback: function(nread, buf) {
        assert.strictEqual(buf, bufPool[bufPoolIdx]);
        received += nread;
        incoming.push(Buffer.from(buf.slice(0, nread)));
      }
    }
  }).on('data', common.mustNotCall()).on('end', common.mustCall(() => {
    assert.strictEqual(received, message.length);
    assert.deepStrictEqual(Buffer.concat(incoming), message);
    assert.strictEqual(bufPoolUsage, 7);
  }));
});

// Test Uint8Array callback support
net.createServer(common.mustCall(function(this: import("native:net").Server, socket: Socket) {
  this.close();
  socket.end(message);
})).listen(0, function(this: import("native:net").Server) {
  let received = 0;
  let incoming = new Uint8Array(0);
  const bufPool = [ new Uint8Array(2), new Uint8Array(2), new Uint8Array(2) ];
  let bufPoolIdx = -1;
  let bufPoolUsage = 0;
  net.connect({
    port: (this.address() as AddressInfo).port,
    onread: {
      buffer: () => {
        ++bufPoolUsage;
        bufPoolIdx = (bufPoolIdx + 1) % bufPool.length;
        return bufPool[bufPoolIdx];
      },
      callback: function(nread, buf) {
        assert.strictEqual(buf, bufPool[bufPoolIdx]);
        received += nread;
        const newIncoming = new Uint8Array(incoming.length + nread);
        newIncoming.set(incoming);
        newIncoming.set(buf.slice(0, nread), incoming.length);
        incoming = newIncoming;
      }
    }
  }).on('data', common.mustNotCall()).on('end', common.mustCall(() => {
    assert.strictEqual(received, message.length);
    assert.deepStrictEqual(incoming, new Uint8Array(message));
    assert.strictEqual(bufPoolUsage, 7);
  }));
});

// Test explicit socket pause
net.createServer(common.mustCall(function(this: import("native:net").Server, socket: Socket) {
  this.close();
  socket.end(message);
})).listen(0, function(this: import("native:net").Server) {
  let received = 0;
  const buffers: Buffer[] = [];
  const sockBuf = Buffer.alloc(8);
  let paused = false;
  net.connect({
    port: (this.address() as AddressInfo).port,
    onread: {
      buffer: sockBuf,
      callback: function(this: Socket, nread: number, buf: Uint8Array) {
        assert.strictEqual(paused, false);
        assert.strictEqual(buf, sockBuf);
        received += nread;
        buffers.push(Buffer.from(buf.slice(0, nread)));
        paused = true;
        this.pause();
        setTimeout(() => {
          paused = false;
          this.resume();
        }, 100);
      }
    }
  }).on('data', common.mustNotCall()).on('end', common.mustCall(() => {
    assert.strictEqual(received, message.length);
    assert.deepStrictEqual(Buffer.concat(buffers), message);
  }));
});

// Test implicit socket pause
net.createServer(common.mustCall(function(this: import("native:net").Server, socket: Socket) {
  this.close();
  socket.end(message);
})).listen(0, function(this: import("native:net").Server) {
  let received = 0;
  const buffers: Buffer[] = [];
  const sockBuf = Buffer.alloc(8);
  let paused = false;
  net.connect({
    port: (this.address() as AddressInfo).port,
    onread: {
      buffer: sockBuf,
      callback: function(this: Socket, nread: number, buf: Uint8Array) {
        assert.strictEqual(paused, false);
        assert.strictEqual(buf, sockBuf);
        received += nread;
        buffers.push(Buffer.from(buf.slice(0, nread)));
        paused = true;
        setTimeout(() => {
          paused = false;
          this.resume();
        }, 100);
        return false;
      }
    }
  }).on('data', common.mustNotCall()).on('end', common.mustCall(() => {
    assert.strictEqual(received, message.length);
    assert.deepStrictEqual(Buffer.concat(buffers), message);
  }));
});
