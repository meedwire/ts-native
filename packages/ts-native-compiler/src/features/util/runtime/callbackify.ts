/** `util.callbackify`, woven only when a source imports it. */
import { __ntsc_process_queue_tick } from "native:process";

type __NtscNodeCallback = (error: unknown, result?: unknown) => void;

/** The callback runs in a `nextTick`, out of the promise: what it throws is uncaught, as in Node. */
export function __ntsc_util_callbackify(original: (...args: unknown[]) => Promise<unknown>): (...args: unknown[]) => void {
  return (...args: unknown[]): void => {
    const callback = args.pop();
    if (typeof callback !== "function") throw new TypeError("The \"last argument\" argument must be of type function");
    const done = callback as __NtscNodeCallback;
    original(...args).then(
      (result: unknown): void => { __ntsc_process_queue_tick((): void => { done(null, result); }, []); },
      (reason: unknown): void => {
        // `null` means "no error" to the callback, so a falsy reason goes inside an error.
        let error = reason;
        if (!reason) {
          const wrapped = new Error("Promise was rejected with falsy value");
          (wrapped as unknown as Record<string, unknown>).code = "ERR_FALSY_VALUE_REJECTION";
          (wrapped as unknown as Record<string, unknown>).reason = reason;
          error = wrapped;
        }
        __ntsc_process_queue_tick((): void => { done(error); }, []);
      },
    );
  };
}

export { __ntsc_util_callbackify as callbackify };
