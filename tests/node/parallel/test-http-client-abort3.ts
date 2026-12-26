// Port of test/parallel/test-http-client-abort3.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
import http from "native:http";
import net from "native:net";

function createConnection() {
  const socket = new net.Socket();

  process.nextTick(function() {
    socket.destroy(new Error('Oops'));
  });

  return socket;
}

{
  const req = http.get({ createConnection });

  req.on('error', common.expectsError({ name: 'Error', message: 'Oops' }));
  req.abort();
}

{
  class CustomAgent extends http.Agent {}
  CustomAgent.prototype.createConnection = createConnection;

  const req = http.get({ agent: new CustomAgent() });

  req.on('error', common.expectsError({ name: 'Error', message: 'Oops' }));
  req.abort();
}
