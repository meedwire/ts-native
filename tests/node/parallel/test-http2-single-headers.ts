// Port of test/parallel/test-http2-single-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the computed-key header literals are built with common.setKey on a Record<string, string | string[]> (Strong forbids computed keys in object literals).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();

// Each of these headers must appear only once
const singles = [
  'content-type',
  'user-agent',
  'referer',
  'authorization',
  'proxy-authorization',
  'if-modified-since',
  'if-unmodified-since',
  'from',
  'location',
  'max-forwards',
];

server.on('stream', common.mustNotCall());

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  for (const i of singles) {
    const dup: Record<string, string> = {};
    common.setKey(dup, i, 'abc');
    common.setKey(dup, i.toUpperCase(), 'xyz');
    const multi: Record<string, string[]> = {};
    common.setKey(multi, i, ['abc', 'xyz']);
    assert.throws(
      () => client.request(dup),
      {
        code: 'ERR_HTTP2_HEADER_SINGLE_VALUE',
        name: 'TypeError',
        message: `Header field "${i}" must only have a single value`
      }
    );

    assert.throws(
      () => client.request(multi),
      {
        code: 'ERR_HTTP2_HEADER_SINGLE_VALUE',
        name: 'TypeError',
        message: `Header field "${i}" must only have a single value`
      }
    );
  }

  server.close();
  client.close();
}));
