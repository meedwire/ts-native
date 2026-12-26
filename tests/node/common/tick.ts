// Typed port of Node's test/common/tick.js (v22.22.2): calls cb after x turns
// of the check phase (setImmediate).
import { setImmediate } from "native:timers";
import "native:string";

export default function tick(x: number, cb?: () => void): void {
  function ontick(): void {
    if (--x === 0) {
      if (typeof cb === "function") cb();
    } else {
      setImmediate(ontick);
    }
  }
  setImmediate(ontick);
}
