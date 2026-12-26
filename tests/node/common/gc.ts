// Typed port of Node's test/common/gc.js (v22.22.2), the part the ported tests
// use: onGC. The hook keeps the tracked id in a closure variable where Node
// keeps it on the hook object (`this.trackedId`); one hook per call either way.
// Left out (unused by the ported tests): gcUntil, checkIfCollectable,
// runAndBreathe, checkIfCollectableByCounting.
import async_hooks from "native:async_hooks";
import assert from "native:assert";
import "native:string";
import * as common from "./index.ts";

const gcTrackerMap = new WeakMap<object, async_hooks.AsyncResource>();
const gcTrackerTag = "NODE_TEST_COMMON_GC_TRACKER";

/** What onGC calls once the tracked object is collected. */
export interface GCListener {
  ongc(): void;
}

/**
 * Installs a garbage collection listener for the specified object.
 * Uses async_hooks for GC tracking, which may affect test functionality.
 * A full setImmediate() invocation passes between a global.gc() call and the listener being invoked.
 */
export function onGC(obj: object, gcListener: GCListener): void {
  let trackedId: number | undefined;
  const onGcAsyncHook = async_hooks.createHook({
    init: common.mustCallAtLeast(function (id: number, type: string): void {
      if (trackedId === undefined) {
        assert.strictEqual(type, gcTrackerTag);
        trackedId = id;
      }
    }),
    destroy(id: number): void {
      assert.notStrictEqual(trackedId, -1);
      if (id === trackedId) {
        gcListener.ongc();
        onGcAsyncHook.disable();
      }
    },
  }).enable();

  gcTrackerMap.set(obj, new async_hooks.AsyncResource(gcTrackerTag));
}
