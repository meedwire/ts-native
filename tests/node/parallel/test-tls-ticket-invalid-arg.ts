// Port of test/parallel/test-tls-ticket-invalid-arg.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: @ts-expect-error on setTicketKeys(arg) in the invalid-values loop, which passes non-buffers on purpose to prove the runtime validation.
import { Buffer } from "native:buffer";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import assert from "native:assert";
import tls from "native:tls";

const server = new tls.Server();

[null, undefined, 0, 1, 1n, Symbol(), {}, [], true, false, '', () => {}]
  .forEach((arg) =>
    assert.throws(
      // @ts-expect-error the values are invalid on purpose
      () => server.setTicketKeys(arg),
      { code: 'ERR_INVALID_ARG_TYPE' }
    ));

[new Uint8Array(1), Buffer.from([1]), new DataView(new ArrayBuffer(2))].forEach(
  (arg) =>
    assert.throws(() => {
      server.setTicketKeys(arg);
    }, /Session ticket keys must be a 48-byte buffer/)
);
