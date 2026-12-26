// Port of test/parallel/test-net-listen-after-destroying-stdin.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Just test that destroying stdin doesn't mess up listening on a server.
// This is a regression test for
// https://github.com/nodejs/node-v0.x-archive/issues/746.
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";

process.stdin.destroy();

const server: import("native:net").Server = net.createServer(common.mustCall((socket: Socket) => {
  console.log('accepted...');
  socket.end(common.mustCall(() => { console.log('finished...'); }));
  server.close(common.mustCall(() => { console.log('closed'); }));
}));


server.listen(0, common.mustCall(() => {
  console.log('listening...');

  net.createConnection((server.address() as AddressInfo).port);
}));
