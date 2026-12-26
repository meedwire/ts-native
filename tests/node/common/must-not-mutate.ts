// Node's common.mustNotMutateObjectDeep (test/common/index.js, v22.22.2) in a
// module of its own: it needs Proxy, Reflect and WeakMap, and index.ts is
// compiled into every ported test. port.ts rewrites
// `common.mustNotMutateObjectDeep(...)` to the named import of this module.
// The trap handler is a plain object literal: upstream gives it a null
// prototype (`__proto__: null`, which TS Native Strong rejects); no
// Object.prototype member is a trap name, so the proxy behaves the same.
import assert from "native:assert";
import util from "native:util";
import "native:string";

const mustNotMutateObjectDeepProxies = new WeakMap<object, object>();

export function mustNotMutateObjectDeep<T extends object>(original: T): T {
  // Return primitives and functions directly. Primitives are immutable, and
  // proxied functions are impossible to compare against originals, e.g. with
  // `assert.deepEqual()`.
  if (original === null || typeof original !== "object") {
    return original;
  }

  const cachedProxy = mustNotMutateObjectDeepProxies.get(original);
  if (cachedProxy) {
    return cachedProxy as T;
  }


  const handler: ProxyHandler<T> = {
    defineProperty(target: T, property: string | symbol): boolean {
      assert.fail(`Expected no side effects, got ${util.inspect(property)} ` +
                  "defined");
    },
    deleteProperty(target: T, property: string | symbol): boolean {
      assert.fail(`Expected no side effects, got ${util.inspect(property)} ` +
                  "deleted");
    },
    get(target: T, prop: string | symbol, receiver: unknown): unknown {
      const value: unknown = Reflect.get(target, prop, receiver);
      // Primitives and functions are returned as they are (Node's first check).
      return value !== null && typeof value === "object" ? mustNotMutateObjectDeep(value) : value;
    },
    preventExtensions(target: T): boolean {
      assert.fail("Expected no side effects, got extensions prevented on " +
                  util.inspect(target));
    },
    set(target: T, property: string | symbol, value: unknown): boolean {
      assert.fail(`Expected no side effects, got ${util.inspect(value)} ` +
                  `assigned to ${util.inspect(property)}`);
    },
    setPrototypeOf(target: T, prototype: object | null): boolean {
      assert.fail(`Expected no side effects, got set prototype to ${prototype}`);
    },
  };

  const proxy = new Proxy(original, handler);
  mustNotMutateObjectDeepProxies.set(original, proxy);
  return proxy;
}
