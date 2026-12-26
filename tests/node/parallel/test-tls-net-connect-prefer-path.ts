// Port of test/parallel/test-tls-net-connect-prefer-path.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the module `lib` (net | tls) is typed `typeof net | typeof tls` and the `createServer(...args)` / `connect` calls are split per module (no spread of heterogeneous args); `addressText` replaces `address().port || address()` (pipe address is a string); callbacks are typed; `listen(tcp ? 0 : PIPE)` is split into two calls (the union argument matches no overload).
import { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

// This tests that both tls and net will ignore host and port if path is
// provided.

if (!common.hasCrypto)
  common.skip('missing crypto');

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

import tls from "native:tls";
import net from "native:net";
import assert from "native:assert";

type Lib = typeof net | typeof tls;

function libName(lib: Lib) {
  return lib === net ? 'net' : 'tls';
}

// A pipe server reports its path (string), a TCP server its AddressInfo.
function addressText(server: import("native:net").Server): string {
  const address = server.address();
  if (address === null) return '';
  return typeof address === 'string' ? address : `${address.port}`;
}

function mkServer(lib: Lib, tcp: boolean, cb: (server: import("native:net").Server) => void) {
  const handler = (socket: Socket) => {
    socket.write(`${libName(lib)}:${addressText(server)}`);
    socket.end();
  };
  const server: import("native:net").Server = lib === tls ?
    tls.createServer({
      cert: fixtures.readKey('rsa_cert.crt'),
      key: fixtures.readKey('rsa_private.pem')
    }, handler) :
    net.createServer(handler);
  const onListening = common.mustCall(() => cb(server));
  if (tcp) server.listen(0, onListening);
  else server.listen(common.PIPE, onListening);
}

function testLib(lib: Lib, cb: () => void) {
  mkServer(lib, true, (tcpServer) => {
    mkServer(lib, false, (unixServer) => {
      const bufs: Buffer[] = [];
      const options = {
        path: addressText(unixServer),
        port: (tcpServer.address() as AddressInfo).port,
        host: 'localhost',
        rejectUnauthorized: false
      };
      const onConnect = () => {
        client.on('data', common.mustCall((d: Buffer) => {
          bufs.push(d);
        }));
        client.on('end', common.mustCall(() => {
          const resp = Buffer.concat(bufs).toString();
          assert.strictEqual(resp, `${libName(lib)}:${addressText(unixServer)}`);
          tcpServer.close();
          unixServer.close();
          cb();
        }));
      };
      const client: Socket = lib === tls ? tls.connect(options, onConnect) : net.connect(options, onConnect);
    });
  });
}

testLib(net, common.mustCall(() => testLib(tls, common.mustCall())));
