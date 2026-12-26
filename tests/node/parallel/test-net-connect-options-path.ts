// Port of test/parallel/test-net-connect-options-path.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the connect listener's this is the client socket.
import "native:string";
import type { Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";

// This file tests the option handling of net.connect,
// net.createConnect, and new Socket().connect

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

const CLIENT_VARIANTS = 12;

// Test connect(path)
{
  const prefix = `${common.PIPE}-net-connect-options-path`;
  const serverPath = `${prefix}-server`;
  let counter = 0;
  const server: import("native:net").Server = net.createServer()
  .on('connection', common.mustCall(function(socket: Socket) {
    socket.end('ok');
  }, CLIENT_VARIANTS))
  .listen(serverPath, common.mustCall(function() {
    const getConnectCb = () => common.mustCall(function(this: Socket) {
      this.end();
      this.on('close', common.mustCall(function() {
        counter++;
        if (counter === CLIENT_VARIANTS) {
          server.close();
        }
      }));
    });

    // CLIENT_VARIANTS depends on the following code
    net.connect(serverPath, getConnectCb()).resume();
    net.connect(serverPath)
      .on('connect', getConnectCb())
      .resume();
    net.createConnection(serverPath, getConnectCb()).resume();
    net.createConnection(serverPath)
      .on('connect', getConnectCb())
      .resume();
    new net.Socket().connect(serverPath, getConnectCb()).resume();
    new net.Socket().connect(serverPath)
      .on('connect', getConnectCb())
      .resume();
    net.connect({ path: serverPath }, getConnectCb()).resume();
    net.connect({ path: serverPath })
      .on('connect', getConnectCb())
      .resume();
    net.createConnection({ path: serverPath }, getConnectCb()).resume();
    net.createConnection({ path: serverPath })
      .on('connect', getConnectCb())
      .resume();
    new net.Socket().connect({ path: serverPath }, getConnectCb()).resume();
    new net.Socket().connect({ path: serverPath })
      .on('connect', getConnectCb())
      .resume();
  }));
}
