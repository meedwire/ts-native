// Port of test/parallel/test-https-agent-additional-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `new Map<string, OptionValue>` has explicit type arguments; `variations` params are typed; the computed key `{ ...base, [key]: val }` becomes `common.setKey` on the base options (same resulting options object); the native:map entry is `{ key, value }`, not a tuple.
// Adapted: tls.Server(...)/https.Server(...)/https.Agent(...) without `new` take `new` (Node's constructors return `new` themselves).
import process from "native:process";
import { Map } from "native:map";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import crypto from "native:crypto";
import https from "native:https";
import * as fixtures from "../common/fixtures.ts";

const options: Record<string, import("native:buffer").Buffer | string> = {
  key: fixtures.readKey('agent1-key.pem'),
  cert: fixtures.readKey('agent1-cert.pem'),
  ca: fixtures.readKey('ca1-cert.pem'),
  minVersion: 'TLSv1.1',
};

if (!process.features.openssl_is_boringssl) {
  options.ciphers = 'ALL@SECLEVEL=0';
}

const server = new https.Server(options, (req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end('hello world\n');
});

function getBaseOptions(port: number) {
  const baseOptions: Record<string, string | number | string | import("native:buffer").Buffer | boolean> = {
    path: '/',
    port: port,
    ca: options.ca,
    rejectUnauthorized: true,
    servername: 'agent1',
  };

  if (!process.features.openssl_is_boringssl) {
    baseOptions.ciphers = 'ALL@SECLEVEL=0';
  }

  return baseOptions;
}

type OptionValue = string | number | boolean | import("native:buffer").Buffer;

const updatedValues = new Map<string, OptionValue>([
  ['dhparam', fixtures.readKey('dh2048.pem')],
  ['ecdhCurve', 'secp384r1'],
  ['honorCipherOrder', true],
  ['minVersion', 'TLSv1.1'],
  ['maxVersion', 'TLSv1.3'],
  ['secureOptions', crypto.constants.SSL_OP_CIPHER_SERVER_PREFERENCE],
  ['secureProtocol', 'TLSv1_1_method'],
  ['sessionIdContext', 'sessionIdContext'],
]);

let value: { toString: () => string; };
function variations(iter: ReturnType<typeof updatedValues.entries>, port: number, cb?: () => void) {
  return common.mustCall((res: IncomingMessage) => {
    res.resume();
    https.globalAgent.once('free', common.mustCall(() => {
      // Verify that the most recent connection is in the freeSockets pool.
      const keys: string[] = Object.keys(https.globalAgent.freeSockets);
      if (value) {
        assert.ok(
          keys.some((val) => val.startsWith(value.toString() + ':') ||
                            val.endsWith(':' + value.toString()) ||
                            val.includes(':' + value.toString() + ':')),
          `missing value: ${value.toString()} in ${keys}`
        );
      }
      const next = iter.next();

      if (next.done) {
        https.globalAgent.destroy();
        server.close();
      } else {
        // Save `value` for check the next time.
        const [key, val] = next.value;
        value = val;
        const requestOptions = getBaseOptions(port);
        common.setKey(requestOptions, key, val);
        https.get(requestOptions,
                  variations(iter, port, cb));
      }
    }));
  });
}

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  https.globalAgent.keepAlive = true;
  https.get(getBaseOptions(port), variations(updatedValues.entries(), port));
}));
