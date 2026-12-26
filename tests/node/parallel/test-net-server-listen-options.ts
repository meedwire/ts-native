// Port of test/parallel/test-net-server-listen-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: `options !== null` narrows the unknown parameter after typeof (no caller passes null).
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net, { type Server } from "native:net";

function close(this: import("native:net").Server) { this.close(); }

{
  // Test listen()
  net.createServer().listen().on('listening', common.mustCall(close));
  // Test listen(cb)
  net.createServer().listen(common.mustCall(close));
  // Test listen(port)
  net.createServer().listen(0).on('listening', common.mustCall(close));
  // Test listen({port})
  net.createServer().listen({ port: 0 })
    .on('listening', common.mustCall(close));
}

// Test listen(port, cb) and listen({ port }, cb) combinations
// The ports go through as given, of any type: some Node takes ('0', null), some it rejects (ERR_SOCKET_BAD_PORT).
type ListenPort = number | string | null | undefined;
const listenOnPort = [
  // @ts-expect-error: a port of any type, on purpose
  (port: ListenPort, cb: (this: Server) => void) => net.createServer().listen({ port }, cb),
  // @ts-expect-error: a port of any type, on purpose
  (port: ListenPort, cb: (this: Server) => void) => net.createServer().listen(port, cb),
];

{
  const assertPort = () => {
    return common.expectsError({
      code: 'ERR_SOCKET_BAD_PORT',
      name: 'RangeError'
    });
  };

  for (const listen of listenOnPort) {
    // Arbitrary unused ports
    listen('0', common.mustCall(close));
    listen(0, common.mustCall(close));
    listen(undefined, common.mustCall(close));
    listen(null, common.mustCall(close));
    // Test invalid ports
    assert.throws(() => listen(-1, common.mustNotCall()), assertPort());
    assert.throws(() => listen(NaN, common.mustNotCall()), assertPort());
    assert.throws(() => listen(123.456, common.mustNotCall()), assertPort());
    assert.throws(() => listen(65536, common.mustNotCall()), assertPort());
    assert.throws(() => listen(1 / 0, common.mustNotCall()), assertPort());
    assert.throws(() => listen(-1 / 0, common.mustNotCall()), assertPort());
  }
  // In listen(options, cb), port takes precedence over path
  assert.throws(() => {
    net.createServer().listen({ port: -1, path: common.PIPE },
                              common.mustNotCall());
  }, assertPort());
}

{
  function shouldFailToListen(options: unknown) {
    const fn = () => {
      // @ts-expect-error: options of a wrong shape, on purpose (ERR_INVALID_ARG_VALUE)
      net.createServer().listen(options, common.mustNotCall());
    };

    if (typeof options === 'object' && options !== null &&
      !(('port' in options) || ('path' in options))) {
      assert.throws(fn,
                    {
                      code: 'ERR_INVALID_ARG_VALUE',
                      name: 'TypeError',
                      message: /^The argument 'options' must have the property "port" or "path"\. Received .+$/,
                    });
    } else {
      assert.throws(fn,
                    {
                      code: 'ERR_INVALID_ARG_VALUE',
                      name: 'TypeError',
                      message: /^The argument 'options' is invalid\. Received .+$/,
                    });
    }
  }

  // @ts-expect-error: Node's test passes a second argument, which shouldFailToListen ignores
  shouldFailToListen(false, { port: false });
  shouldFailToListen({ port: false });
  shouldFailToListen(true);
  shouldFailToListen({ port: true });
  // Invalid fd as listen(handle)
  shouldFailToListen({ fd: -1 });
  // Invalid path in listen(options)
  shouldFailToListen({ path: -1 });

  // Neither port or path are specified in options
  shouldFailToListen({});
  shouldFailToListen({ host: 'localhost' });
  shouldFailToListen({ host: 'localhost:3000' });
  shouldFailToListen({ host: { port: 3000 } });
  shouldFailToListen({ exclusive: true });
}
