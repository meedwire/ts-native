/** What runs a program of these in Bun: the modules of the everyday cycle, and threads as `documentation/reference/THREADS.md` says: what crosses is a copy, a worker takes one message at a time. */
import "../dev/bun-engine-preload.ts";
import { plugin } from "bun";

const later = (): Promise<void> => new Promise<void>((done) => { setImmediate(done); });
async function background<R>(work: () => R): Promise<R> { await later(); return structuredClone(work()); }
async function parallel<T, R>(items: readonly T[], work: (item: T, index: number) => R): Promise<R[]> {
  const copies = structuredClone(items), out: R[] = [];
  for (const [index, item] of copies.entries()) { await later(); out.push(structuredClone(work(item, index))); }
  return out;
}
function worker<M, R>(setup: () => (message: M) => R): { send: (message: M) => Promise<R>; close: () => void } {
  let task: ((message: M) => R) | undefined, last: Promise<unknown> = later();
  return {
    send(message) {
      const copy = structuredClone(message), answer = last.then(async () => { await later(); task ??= setup(); return structuredClone(task(copy)); });
      last = answer.catch(() => {});
      return answer;
    },
    close() {},
  };
}
plugin({ name: "fuzz-threads", setup(build) { build.module("native:threads", () => ({ exports: { background, parallel, worker }, loader: "object" })); } });
