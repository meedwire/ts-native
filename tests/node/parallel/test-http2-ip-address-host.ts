// Port of test/parallel/test-http2-ip-address-host.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { JSON } from "native:json";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) { common.skip('missing crypto'); };
import assert from "native:assert";
import * as fixtures from "../common/fixtures.ts";
import h2 from "native:http2";

function loadKey(keyname: string) {
  return fixtures.readKey(keyname, 'binary');
}

const key = loadKey('agent8-key.pem');
const cert = fixtures.readKey('agent8-cert.pem');

const server = h2.createSecureServer({ key, cert });
const hasIPv6 = common.hasIPv6;
const testCount = hasIPv6 ? 2 : 1;

server.on('stream', common.mustCall((stream) => {
  const session = stream.session;
  assert.strictEqual(session!.servername, undefined);
  stream.respond({ 'content-type': 'application/json' });
  stream.end(JSON.stringify({
    servername: session!.servername,
    originSet: session!.originSet
  })
  );
}, testCount));

let done = 0;

server.listen(0, common.mustCall(() => {
  function handleRequest(url: string) {
    const client = h2.connect(url,
                              { rejectUnauthorized: false });
    const req = client.request();
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (d: string) => data += d);
    req.on('end', common.mustCall(() => {
      const originSet = req.session!.originSet;
      assert.strictEqual(originSet![0], url);
      client.close();
      if (++done === testCount) server.close();
    }));
  }

  const ipv4Url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ipv6Url = `https://[::1]:${(server.address() as AddressInfo).port}`;
  handleRequest(ipv4Url);
  if (hasIPv6) handleRequest(ipv6Url);
}));
