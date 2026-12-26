// Port of test/parallel/test-http-client-abort-unix-socket.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import http from "native:http";

const server = http.createServer(common.mustNotCall());

class Agent extends http.Agent {
  createConnection(options, oncreate) {
    const socket = super.createConnection(options, oncreate);
    socket.once('close', () => server.close());
    return socket;
  }
}

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

server.listen(common.PIPE, common.mustCall(() => {
  const req = http.get({
    agent: new Agent(),
    socketPath: common.PIPE
  });

  req.abort();
}));
