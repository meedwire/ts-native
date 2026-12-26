// Port of test/parallel/test-dns-cancel-reverse-lookup.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import * as dnstools from "../common/dns.ts";
import { Resolver } from "native:dns";
import assert from "native:assert";
import dgram from "native:dgram";

const server = dgram.createSocket('udp4');
const resolver = new Resolver();

server.bind(0, common.mustCall(() => {
  resolver.setServers([`127.0.0.1:${(server.address() as AddressInfo).port}`]);
  resolver.reverse('123.45.67.89', common.mustCall((err, res) => {
    assert.strictEqual(err.code, 'ECANCELLED');
    assert.strictEqual(err.syscall, 'getHostByAddr');
    assert.strictEqual(err.hostname, '123.45.67.89');
    server.close();
  }));
}));

server.on('message', common.mustCall((msg, { address, port }) => {
  const parsed = dnstools.parseDNSPacket(msg);
  const domain = parsed.questions[0].domain;
  assert.strictEqual(domain, '89.67.45.123.in-addr.arpa');

  // Do not send a reply.
  resolver.cancel();
}));
