// Port of test/parallel/test-http-host-header-ipv6-fail.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// When using the object form of http.request and using an IPv6 address
// as a hostname, and using a non-standard port, the Host header
// is improperly formatted.
// Issue: https://github.com/nodejs/node/issues/5308
// As per https://tools.ietf.org/html/rfc7230#section-5.4 and
// https://tools.ietf.org/html/rfc3986#section-3.2.2
// the IPv6 address should be enclosed in square brackets
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

// Adapted for TS Native Strong (types only): the server's request counter is
// declared on http.Server, the request options are typed RequestOptions, and
// createLocalConnection's `this` is the server address.
declare module "native:http" {
  interface Server { requests?: number }
}

const requests: import("native:http").RequestOptions[] = [
  { host: 'foo:1234', headers: { expectedhost: 'foo:1234:80' } },
  { host: '::1', headers: { expectedhost: '[::1]:80' } },
];

function createLocalConnection(this: import("native:net").AddressInfo, options: import("native:http").RequestOptions): import("native:net").Socket {
  options.host = undefined;
  options.port = this.port;
  options.path = undefined;
  return net.createConnection(options as import("native:net").NetConnectOpts);
}

http.createServer(common.mustCall(function(this: import("native:http").Server, req: IncomingMessage, res: ServerResponse) {
  this.requests ||= 0;
  assert.strictEqual(req.headers.host, req.headers.expectedhost);
  res.end();
  if (++this.requests === requests.length)
    this.close();
}, requests.length)).listen(0, function(this: import("native:http").Server) {
  const address = this.address() as import("native:net").AddressInfo;
  for (let i = 0; i < requests.length; ++i) {
    requests[i].createConnection =
      common.mustCall(createLocalConnection.bind(address));
    http.get(requests[i]);
  }
});
