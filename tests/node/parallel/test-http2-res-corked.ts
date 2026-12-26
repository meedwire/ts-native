// Port of test/parallel/test-http2-res-corked.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import { URL } from "native:url";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); }

// Test for Http2ServerResponse#[writableCorked,cork,uncork]

import { strictEqual } from "native:assert";
import http2 from "native:http2";

{
  let corksLeft = 0;
  const server = http2.createServer(common.mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
    strictEqual(res.writableCorked, corksLeft);
    res.write(Buffer.from('1'.repeat(1024)));
    res.cork();
    corksLeft++;
    strictEqual(res.writableCorked, corksLeft);
    res.write(Buffer.from('1'.repeat(1024)));
    res.cork();
    corksLeft++;
    strictEqual(res.writableCorked, corksLeft);
    res.write(Buffer.from('1'.repeat(1024)));
    res.cork();
    corksLeft++;
    strictEqual(res.writableCorked, corksLeft);
    res.write(Buffer.from('1'.repeat(1024)));
    res.cork();
    corksLeft++;
    strictEqual(res.writableCorked, corksLeft);
    res.uncork();
    corksLeft--;
    strictEqual(res.writableCorked, corksLeft);
    res.uncork();
    corksLeft--;
    strictEqual(res.writableCorked, corksLeft);
    res.uncork();
    corksLeft--;
    strictEqual(res.writableCorked, corksLeft);
    res.uncork();
    corksLeft--;
    strictEqual(res.writableCorked, corksLeft);
    res.end();
  }));
  server.listen(0, common.mustCall(() => {
    const URL = `http://localhost:${(server.address() as AddressInfo).port}`;
    const client = http2.connect(URL);
    const req = client.request();
    req.on('data', common.mustCall(2));
    req.on('end', common.mustCall(() => {
      server.close();
      client.close();
    }));
  }));
}
