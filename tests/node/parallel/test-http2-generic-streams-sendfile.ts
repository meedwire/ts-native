// Port of test/parallel/test-http2-generic-streams-sendfile.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";
import fs from "native:fs";
import { duplexPair } from "native:stream";

{
  const server = http2.createServer();
  server.on('stream', common.mustCall((stream, headers) => {
    stream.respondWithFile(process.argv[1]);
  }));

  const [ clientSide, serverSide ] = duplexPair();
  server.emit('connection', serverSide);

  const client = http2.connect('http://localhost:80', {
    createConnection: common.mustCall(() => clientSide)
  });

  const req = client.request();

  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 200);
  }));

  req.setEncoding('utf8');
  let data = '';
  req.on('data', (chunk: string) => data += chunk);
  req.on('end', common.mustCall(() => {
    assert.strictEqual(data, fs.readFileSync(process.argv[1], 'utf8'));
    clientSide.destroy();
    clientSide.end();
  }));
  req.end();
}
