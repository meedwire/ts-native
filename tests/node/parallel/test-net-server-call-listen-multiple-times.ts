// Port of test/parallel/test-net-server-call-listen-multiple-times.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

// First test. Check that after error event you can listen right away.
{
  const dummyServer = new net.Server();
  const server = new net.Server();

  // Run some server in order to simulate EADDRINUSE error.
  dummyServer.listen(common.mustCall(() => {
    // Try to listen used port.
    server.listen((dummyServer.address() as AddressInfo).port);
  }));

  server.on('error', common.mustCall((e) => {
    server.listen(common.mustCall(() => {
      dummyServer.close();
      server.close();
    }));
  }));
}

// Second test. Check that second listen call throws an error.
{
  const server = new net.Server();

  server.listen(common.mustCall(() => server.close()));

  assert.throws(() => server.listen(), {
    code: 'ERR_SERVER_ALREADY_LISTEN',
    name: 'Error'
  });
}

// Third test.
// Check that after the close call you can run listen method just fine.
{
  const server = new net.Server();

  server.listen(common.mustCall(() => {
    server.close();
    server.listen(common.mustCall(() => server.close()));
  }));
}
