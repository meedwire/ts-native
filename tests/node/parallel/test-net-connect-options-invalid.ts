// Port of test/parallel/test-net-connect-options-invalid.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the computed key of the option object goes through common.setKey (the same object: port, then the key).
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

{
  const invalidKeys = [
    'objectMode',
    'readableObjectMode',
    'writableObjectMode',
  ];
  invalidKeys.forEach((invalidKey) => {
    const option: Record<string, number | boolean> = {
      port: 8080,
    };
    common.setKey(option, invalidKey, true);
    const message = `The property 'options.${invalidKey}' is not supported. Received true`;

    assert.throws(() => {
      // @ts-expect-error: an unsupported option on purpose (ERR_INVALID_ARG_VALUE).
      net.createConnection(option);
    }, {
      code: 'ERR_INVALID_ARG_VALUE',
      name: 'TypeError',
      message: new RegExp(message)
    });
  });
}

{
  assert.throws(() => {
    // @ts-expect-error: an invalid host on purpose (ERR_INVALID_ARG_TYPE).
    net.createConnection({
      host: ['192.168.0.1'],
      port: 8080,
    });
  }, {
    code: 'ERR_INVALID_ARG_TYPE',
    name: 'TypeError',
  });
}
