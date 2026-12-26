// Port of test/parallel/test-net-server-capture-rejection.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong (types only): the upstream reads server.address().host, which AddressInfo lacks (undefined in Node); it is declared optional.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import events from "native:events";
import { createServer, connect } from "native:net";

declare module "native:net" {
  interface AddressInfo { host?: string }
}

events.captureRejections = true;

const server: import("native:net").Server = createServer(common.mustCall(async (sock) => {
  server.close();

  const _err = new Error('kaboom');
  sock.on('error', common.mustCall((err) => {
    assert.strictEqual(err, _err);
  }));
  throw _err;
}));

server.listen(0, common.mustCall(() => {
  const sock = connect(
    (server.address() as AddressInfo).port,
    (server.address() as AddressInfo).host
  );

  sock.on('close', common.mustCall());
}));
