// Port of test/parallel/test-http-invalidheaderfield.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

import assert from "native:assert";
import EventEmitter from "native:events";
import http from "native:http";

const ee = new EventEmitter();
let count = 3;

const server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('testing_123', 123);
  assert.throws(function() {
    res.setHeader('testing 123', 123);
  }, TypeError);
  res.end('');
});
server.listen(0, function(this: import("native:http").Server) {

  http.get({ port: (this.address() as AddressInfo).port }, function() {
    ee.emit('done');
  });

  assert.throws(
    function() {
      const options = {
        port: (server.address() as AddressInfo).port,
        headers: { 'testing 123': 123 }
      };
      http.get(options, common.mustNotCall());
    },
    function(err) {
      ee.emit('done');
      if (err instanceof TypeError) return true;
    }
  );

  // Should not throw.
  const options = {
    port: (server.address() as AddressInfo).port,
    headers: { 'testing_123': 123 }
  };
  http.get(options, function() {
    ee.emit('done');
  });
});

ee.on('done', function() {
  if (--count === 0) {
    server.close();
  }
});
