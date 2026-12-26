// Port of test/parallel/test-http2-create-client-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the heterogeneous argument-list tables used with `connectItem()` become tables of thunks (`() => h2.connect(...)`) with the same arguments; `maybeClose` types its `client`.
// Typed: a listener's this is its emitter (Node calls it so).
// Tests http2.connect()
import { setImmediate } from "native:timers";
import { URL } from "native:url";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import Countdown from "../common/countdown.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";
import h2 from "native:http2";
import url from "native:url";

{
  const server = h2.createServer();
  server.listen(0);

  server.on('listening', common.mustCall(function(this: import("native:http2").Http2Server) {
    const port = (this.address() as AddressInfo).port;

    const items: (() => h2.ClientHttp2Session)[] = [
      () => h2.connect(`http://localhost:${port}`),
      () => h2.connect(new URL(`http://localhost:${port}`)),
      () => h2.connect(url.parse(`http://localhost:${port}`)),
      () => h2.connect({ port }, { protocol: 'http:' }),
      () => h2.connect({ port, hostname: '127.0.0.1' }, { protocol: 'http:' }),
    ];

    const serverClose = new Countdown(items.length + 1,
                                      () => setImmediate(() => server.close()));

    const maybeClose = common.mustCall((client: h2.ClientHttp2Session) => {
      client.close();
      serverClose.dec();
    }, items.length);

    items.forEach((connectItem) => {
      const client: h2.ClientHttp2Session =
        connectItem()
          .on('connect', common.mustCall(() => maybeClose(client)));
      client.on('close', common.mustCall());
    });

    // Will fail because protocol does not match the server.
    const client = h2.connect({ port: port, protocol: 'https:' })
      .on('error', common.mustCall(() => serverClose.dec()));
    client.on('close', common.mustCall());
  }));
}


{

  const options = {
    key: fixtures.readKey('agent3-key.pem'),
    cert: fixtures.readKey('agent3-cert.pem')
  };

  const server = h2.createSecureServer(options);
  server.listen(0, common.mustCall(() => {
    const port = (server.address() as AddressInfo).port;

    const opts = { rejectUnauthorized: false };

    const items: (() => h2.ClientHttp2Session)[] = [
      () => h2.connect(`https://localhost:${port}`, opts),
      () => h2.connect(new URL(`https://localhost:${port}`), opts),
      () => h2.connect(url.parse(`https://localhost:${port}`), opts),
      () => h2.connect({ port: port, protocol: 'https:' }, opts),
      () => h2.connect({ port: port, hostname: '127.0.0.1', protocol: 'https:' }, opts),
    ];

    const serverClose = new Countdown(items.length,
                                      () => setImmediate(() => server.close()));

    const maybeClose = common.mustCall((client: h2.ClientHttp2Session) => {
      client.close();
      serverClose.dec();
    }, items.length);

    items.forEach((connectItem) => {
      const client: h2.ClientHttp2Session =
        connectItem()
          .on('connect', common.mustCall(() => maybeClose(client)));
    });
  }));
}
