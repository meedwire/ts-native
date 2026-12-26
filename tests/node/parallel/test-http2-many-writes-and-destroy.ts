// Port of test/parallel/test-http2-many-writes-and-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";

{
  const server = http2.createServer((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
    req.pipe(res);
  });

  server.listen(0, () => {
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    const client = http2.connect(url);
    const req = client.request({ ':method': 'POST' });

    for (let i = 0; i < 4000; i++) {
      req.write(Buffer.alloc(6));
    }

    req.on('close', common.mustCall(() => {
      console.log('(req onclose)');
      server.close();
      client.close();
    }));

    req.once('data', common.mustCall(() => req.destroy()));
  });
}
