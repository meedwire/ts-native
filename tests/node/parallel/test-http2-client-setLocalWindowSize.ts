// Port of test/parallel/test-http2-client-setLocalWindowSize.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: the stream parameter of the (never called) handlers is annotated; @ts-expect-error on the setLocalWindowSize call that passes a non-number on purpose.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";
import type { ServerHttp2Stream } from "native:http2";

{
  const server = http2.createServer();
  server.on('stream', common.mustNotCall((stream: ServerHttp2Stream) => {
    stream.respond();
    stream.end('ok');
  }));

  const types = {
    boolean: true,
    function: () => {},
    number: 1,
    object: {},
    array: [],
    null: null,
  };

  server.listen(0, common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

    client.on('connect', common.mustCall(() => {
      const outOfRangeNum = 2 ** 32;
      assert.throws(
        () => client.setLocalWindowSize(outOfRangeNum),
        {
          name: 'RangeError',
          code: 'ERR_OUT_OF_RANGE',
          message: 'The value of "windowSize" is out of range.' +
            ' It must be >= 0 && <= 2147483647. Received ' + outOfRangeNum
        }
      );

      // Throw if something other than number is passed to setLocalWindowSize
      Object.entries(types).forEach(([type, value]) => {
        if (type === 'number') {
          return;
        }

        assert.throws(
          // @ts-expect-error value is not a number on purpose
          () => client.setLocalWindowSize(value),
          {
            name: 'TypeError',
            code: 'ERR_INVALID_ARG_TYPE',
            message: 'The "windowSize" argument must be of type number.' +
                    common.invalidArgTypeHelper(value)
          }
        );
      });

      server.close();
      client.close();
    }));
  }));
}

{
  const server = http2.createServer();
  server.on('stream', common.mustNotCall((stream: ServerHttp2Stream) => {
    stream.respond();
    stream.end('ok');
  }));

  server.listen(0, common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

    client.on('connect', common.mustCall(() => {
      const windowSize = 2 ** 20;
      const defaultSetting = http2.getDefaultSettings();
      client.setLocalWindowSize(windowSize);

      assert.strictEqual(client.state.effectiveLocalWindowSize, windowSize);
      assert.strictEqual(client.state.localWindowSize, windowSize);
      assert.strictEqual(
        client.state.remoteWindowSize,
        defaultSetting.initialWindowSize
      );

      server.close();
      client.close();
    }));
  }));
}

{
  const server = http2.createServer();
  server.on('stream', common.mustNotCall((stream: ServerHttp2Stream) => {
    stream.respond();
    stream.end('ok');
  }));

  server.listen(0, common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

    client.on('connect', common.mustCall(() => {
      const windowSize = 20;
      const defaultSetting = http2.getDefaultSettings();
      client.setLocalWindowSize(windowSize);

      assert.strictEqual(client.state.effectiveLocalWindowSize, windowSize);
      assert.strictEqual(
        client.state.localWindowSize,
        defaultSetting.initialWindowSize
      );
      assert.strictEqual(
        client.state.remoteWindowSize,
        defaultSetting.initialWindowSize
      );

      server.close();
      client.close();
    }));
  }));
}
