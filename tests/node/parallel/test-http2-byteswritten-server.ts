// Port of test/parallel/test-http2-byteswritten-server.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import { URL } from "native:url";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const http2Server = http2.createServer(common.mustCall(function(req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) {
  res.socket!.on('finish', common.mustCall(() => {
    assert(req.socket.bytesWritten > 0); // 1094
  }));
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.write(Buffer.from('1'.repeat(1024)));
  res.end();
}));

http2Server.listen(0, common.mustCall(function() {
  const URL = `http://localhost:${(http2Server.address() as AddressInfo).port}`;
  const http2client = http2.connect(URL, { protocol: 'http:' });
  const req = http2client.request({ ':method': 'GET', ':path': '/' });
  req.on('data', common.mustCall());
  req.on('end', common.mustCall(function() {
    http2client.close();
    http2Server.close();
  }));
  req.end();
}));
