// Port of test/parallel/test-net-better-error-messages-port-hostname.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that the error thrown from net.createConnection
// comes with host and port properties.
// See https://github.com/nodejs/node-v0.x-archive/issues/7005
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

import { addresses } from "../common/internet.ts";
import { errorLookupMock, mockedErrorCode } from "../common/dns.ts";

// Using port 0 as hostname used is already invalid.
const c = net.createConnection({
  port: 0,
  host: addresses.INVALID_HOST,
  lookup: common.mustCall(errorLookupMock())
});

c.on('connect', common.mustNotCall());

c.on('error', common.mustCall((error) => {
  assert.ok(!('port' in error));
  assert.ok(!('host' in error));
  assert.throws(() => { throw error; }, {
    errno: mockedErrorCode,
    code: mockedErrorCode,
    name: 'Error',
    message: 'getaddrinfo ENOTFOUND something.invalid',
    hostname: addresses.INVALID_HOST,
    syscall: 'getaddrinfo'
  });
}));
