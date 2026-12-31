/** `Promise.withResolvers()`, woven only when a source calls it. */
import { __ntsc_promise_new } from "./index.ts";

export function __ntsc_promise_with_resolvers(place: string = ""): unknown {
  let resolve!: (value?: unknown) => void, reject!: (reason?: unknown) => void;
  const promise = __ntsc_promise_new((done: (value?: unknown) => void, fail: (reason?: unknown) => void): void => {
    resolve = done;
    reject = fail;
  }, place);
  return { promise, resolve, reject };
}
