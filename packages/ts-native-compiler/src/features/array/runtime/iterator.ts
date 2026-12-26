/** What a walk of a value with its own `[Symbol.iterator]` calls (`parser/own-iterator.ts`). Only programs that write one have it. */
interface Step { readonly done?: boolean; readonly value?: unknown }
interface Walk { next(): Step; return?(): unknown }
interface Walked { [Symbol.iterator](): Walk }

/** The iterator of what may be a list, and null for a list, which is walked by index. */
export function __ntsc_iterator_open(source: Walked | readonly unknown[]): Walk | null {
  return Array.isArray(source) ? null : source[Symbol.iterator]();
}

/** The first `count` values, or all of them with a negative one; the iterator is told when more were left. A list is given as it is. */
export function __ntsc_iterator_take(source: Walked | unknown[], count: number): unknown[] {
  if (Array.isArray(source)) return source;
  const taken: unknown[] = [];
  const walk = source[Symbol.iterator]();
  while (count < 0 || taken.length < count) {
    const step = walk.next();
    if (step.done === true) return taken;
    taken.push(step.value);
  }
  walk.return?.();
  return taken;
}
