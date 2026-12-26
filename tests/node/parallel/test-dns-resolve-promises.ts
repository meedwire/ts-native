// Port of test/parallel/test-dns-resolve-promises.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/test/binding.
// Flags: --expose-internals
import "native:string";
import __node_dns from "native:dns";
import * as common from "../common/index.ts";
import assert from "native:assert";
const { internalBinding } = require('internal/test/binding');
const cares = internalBinding('cares_wrap');
const { UV_EPERM } = internalBinding('uv');
const dnsPromises = __node_dns.promises;

// Stub cares to force an error so we can test DNS error code path.
cares.ChannelWrap.prototype.queryA = () => UV_EPERM;

assert.rejects(
  dnsPromises.resolve('example.org'),
  {
    code: 'EPERM',
    syscall: 'queryA',
    hostname: 'example.org'
  }
).then(common.mustCall());
