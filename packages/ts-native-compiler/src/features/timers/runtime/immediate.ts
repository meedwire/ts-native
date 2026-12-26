/**
 * setImmediate/clearImmediate of native:timers: the callback runs in the check
 * phase of the native:process event loop (after the I/O poll). Woven only when
 * a source imports one of them, so the timer runtime itself is unchanged.
 */
import { __ntsc_process_clear_immediate, __ntsc_process_set_immediate } from "native:process";

type __NtscImmediateCallback = (...args: unknown[]) => void;

class __ntsc_timers_Immediate {
  __ntsc_id: number;
  constructor(id: number) {
    this.__ntsc_id = id;
  }

  ref(): __ntsc_timers_Immediate {
    return this;
  }

  unref(): __ntsc_timers_Immediate {
    return this;
  }

  hasRef(): boolean {
    return true;
  }
}

function __ntsc_timers_setImmediate(callback: __NtscImmediateCallback, ...args: unknown[]): __ntsc_timers_Immediate {
  return new __ntsc_timers_Immediate(__ntsc_process_set_immediate(callback, args));
}

function __ntsc_timers_clearImmediate(immediate: __ntsc_timers_Immediate | undefined): void {
  if (immediate === undefined || immediate === null) return;
  __ntsc_process_clear_immediate(immediate.__ntsc_id);
}

export {
  __ntsc_timers_clearImmediate as clearImmediate,
  __ntsc_timers_setImmediate as setImmediate,
};
