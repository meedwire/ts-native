// Port of test/parallel/test-http-server-drop-connections-in-cluster.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import cluster from "native:cluster";
import http from "native:http";

if (cluster.isPrimary) {
  cluster.fork();
} else {
  const server = http.createServer();
  server.maxConnections = 0;
  server.dropMaxConnection = true;
  // When dropMaxConnection is false, the main process will continue to
  // distribute the request to the child process, if true, the child will
  // close the connection directly and emit drop event.
  server.on('drop', common.mustCall((a) => {
    process.exit();
  }));
  server.listen(common.mustCall(() => {
    http.get(`http://localhost:${(server.address() as AddressInfo).port}`).on('error', console.error);
  }));
}
