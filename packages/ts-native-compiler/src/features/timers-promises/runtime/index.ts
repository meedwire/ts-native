/**
 * native:timers/promises (Node's lib/timers/promises.js): setTimeout and
 * setImmediate as promises, and scheduler.wait / scheduler.yield. An
 * `options.signal` that is or becomes aborted rejects with Node's AbortError
 * (the signal's reason as cause) and cancels the timer; `ref: false` unrefs
 * the timeout. setInterval's async iterator is not implemented.
 */
import { clearTimeout as __ntsc_tp_clear_timeout, setTimeout as __ntsc_tp_set_timeout } from "native:timers";
import { __ntsc_process_set_immediate } from "native:process";
import { __ntsc_errors_abort_error, __ntsc_errors_invalid_arg_type } from "native:errors";
import { __ntsc_stream_on_abort, __ntsc_stream_signal_reason, __ntsc_stream_signal_state, __ntsc_stream_validate_signal } from "native:stream";
import { __ntsc_json_plain_get_property_api } from "native:ts";

/** validateObject(options) and the signal / ref fields. */
function __ntsc_tp_options(options: unknown): unknown[] {
  if (options === undefined) return [undefined, true];
  if (options === null || typeof options !== "object") throw __ntsc_errors_invalid_arg_type("options", "of type object", options);
  const signal = __ntsc_json_plain_get_property_api<unknown>(options, "signal");
  if (signal !== undefined) __ntsc_stream_validate_signal(signal, "options.signal");
  const ref = __ntsc_json_plain_get_property_api<unknown>(options, "ref");
  if (ref !== undefined && typeof ref !== "boolean") throw __ntsc_errors_invalid_arg_type("options.ref", "of type boolean", ref);
  return [signal, ref !== false];
}

/** setTimeout(delay, value, { signal, ref }): resolves with `value` after `delay` ms. */
export function __ntsc_tp_setTimeout(delay?: unknown, value?: unknown, options?: unknown): Promise<unknown> {
  let parsed: unknown[];
  try { parsed = __ntsc_tp_options(options); } catch (error) { return Promise.reject(error); }
  const signal = parsed[0];
  if (signal !== undefined && __ntsc_stream_signal_state(signal) > 0) {
    return Promise.reject(__ntsc_errors_abort_error(__ntsc_stream_signal_reason(signal)));
  }
  const ms = typeof delay === "number" ? delay : 1;
  return new Promise<unknown>((resolve, reject) => {
    let removeAbort: (() => void) | null = null;
    const timer = __ntsc_tp_set_timeout((): void => {
      if (removeAbort !== null) removeAbort();
      resolve(value);
    }, ms);
    if (parsed[1] === false) timer.unref();
    if (signal !== undefined) {
      removeAbort = __ntsc_stream_on_abort(signal, (): void => {
        __ntsc_tp_clear_timeout(timer);
        reject(__ntsc_errors_abort_error(__ntsc_stream_signal_reason(signal)));
      });
    }
  });
}

/** setImmediate(value, { signal }): resolves with `value` in the check phase. */
export function __ntsc_tp_setImmediate(value?: unknown, options?: unknown): Promise<unknown> {
  let parsed: unknown[];
  try { parsed = __ntsc_tp_options(options); } catch (error) { return Promise.reject(error); }
  const signal = parsed[0];
  if (signal !== undefined && __ntsc_stream_signal_state(signal) > 0) {
    return Promise.reject(__ntsc_errors_abort_error(__ntsc_stream_signal_reason(signal)));
  }
  return new Promise<unknown>((resolve, reject) => {
    let settled = false;
    let removeAbort: (() => void) | null = null;
    __ntsc_process_set_immediate((): void => {
      if (settled) return;
      settled = true;
      if (removeAbort !== null) removeAbort();
      resolve(value);
    }, []);
    if (signal !== undefined) {
      removeAbort = __ntsc_stream_on_abort(signal, (): void => {
        if (settled) return;
        settled = true;
        reject(__ntsc_errors_abort_error(__ntsc_stream_signal_reason(signal)));
      });
    }
  });
}

/** scheduler (Node's Scheduler): wait(delay, options) and yield(). */
export class __ntsc_tp_Scheduler {
  wait(delay: unknown, options?: unknown): Promise<unknown> {
    return __ntsc_tp_setTimeout(delay, undefined, options);
  }
  yield(): Promise<unknown> {
    return __ntsc_tp_setImmediate();
  }
}

const __ntsc_tp_scheduler = new __ntsc_tp_Scheduler();

const __ntsc_tp = {
  setTimeout: __ntsc_tp_setTimeout,
  setImmediate: __ntsc_tp_setImmediate,
  scheduler: __ntsc_tp_scheduler,
};

export {
  __ntsc_tp_setTimeout as setTimeout,
  __ntsc_tp_setImmediate as setImmediate,
  __ntsc_tp_scheduler as scheduler,
};
export default __ntsc_tp;
