/** `Promise.any(values)`: the first value, or an AggregateError with the reason of each, in order. In a file of its own for the error, which no other promise makes. */
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_async_reject, __ntsc_async_resolve, __ntsc_promise_resolve, __ntsc_promise_task, __ntsc_promise_then } from "./index.ts";

export function __ntsc_promise_any(values: unknown[], place: string = ""): unknown {
  const out = __ntsc_promise_task(null), reasons: unknown[] = [];
  let remaining = values.length;
  for (let index = 0; index < values.length; index++) __ntsc_array_push_native(reasons, undefined);
  const fail = (): void => __ntsc_async_reject(out, new AggregateError(reasons, "All promises were rejected"), place);
  if (remaining === 0) fail();
  for (let index = 0; index < values.length; index++) {
    const at = index;
    __ntsc_promise_then(
      __ntsc_promise_resolve(values[index]),
      (value: unknown): unknown => {
        __ntsc_async_resolve(out, value);
        return undefined;
      },
      (reason: unknown): unknown => {
        reasons[at] = reason;
        remaining -= 1;
        if (remaining === 0) fail();
        return undefined;
      },
    );
  }
  return out;
}
