// Typed port of Node's `test/common/countdown`: `dec()` counts down and calls the
// callback (a mustCall) when the count reaches zero. `remaining` is a field kept
// in step with the count (the upstream getter; ts-native has no accessors yet).
import assert from "native:assert";
import * as common from "./index.ts";

export default class Countdown {
  remaining: number;
  callback: () => void;

  constructor(limit: number, callback: () => void) {
    this.remaining = limit;
    const counted = common.mustCall(callback);
    this.callback = (): void => {
      counted();
    };
  }

  dec(): number {
    assert.ok(this.remaining > 0, "Countdown expired");
    this.remaining -= 1;
    if (this.remaining === 0) this.callback();
    return this.remaining;
  }
}
