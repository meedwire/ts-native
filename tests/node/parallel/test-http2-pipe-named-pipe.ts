// Port of test/parallel/test-http2-pipe-named-pipe.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: a pipe server's address() is its path.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import http2 from "native:http2";
import fs from "native:fs";
import net from "native:net";

// HTTP/2 servers can listen on a named pipe.

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();
const loc = fixtures.path('person-large.jpg');
const fn = tmpdir.resolve('person-large.jpg');

const server = http2.createServer();

server.on('stream', common.mustCall((stream) => {
  const dest = stream.pipe(fs.createWriteStream(fn));

  stream.on('end', common.mustCall(() => {
    stream.respond();
    stream.end();
  }));

  dest.on('finish', common.mustCall(() => {
    assert.strictEqual(fs.readFileSync(fn).length,
                       fs.readFileSync(loc).length);
  }));
}));

server.listen(common.PIPE, common.mustCall(() => {
  const client = http2.connect('http://localhost', {
    createConnection(url) {
      return net.connect(server.address() as string);
    }
  });

  const req = client.request({ ':method': 'POST' });
  req.on('response', common.mustCall());
  req.resume();

  req.on('close', common.mustCall(() => {
    server.close();
    client.close();
  }));

  const str = fs.createReadStream(loc);
  str.on('end', common.mustCall());
  str.pipe(req);
}));
