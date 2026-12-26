// socket.setTimeout(msecs, callback) validates as Node's getTimerDuration:
// a number (ERR_INVALID_ARG_TYPE otherwise), non-negative and finite
// (ERR_OUT_OF_RANGE), a function callback; `timeout` keeps the value as given.
// Checked against Node.
import { console } from "native:console";
import net from "native:net";
import "native:string";

const socket = new net.Socket();
function attempt(run: () => void): string {
  try {
    run();
    return "ok";
  } catch (error) {
    if (!(error instanceof Error)) return "non-error";
    const e = error as Error & { code?: string };
    return e.name + " " + e.code + " " + e.message;
  }
}
// @ts-expect-error: a string delay on purpose.
console.log(attempt(() => { socket.setTimeout("100"); }));
console.log(attempt(() => { socket.setTimeout(-1); }));
console.log(attempt(() => { socket.setTimeout(NaN); }));
console.log(attempt(() => { socket.setTimeout(Infinity); }));
// @ts-expect-error: a number callback on purpose.
console.log(attempt(() => { socket.setTimeout(10, 1); }));
console.log(attempt(() => { socket.setTimeout(500, (): void => {}); }), socket.timeout);
console.log(attempt(() => { socket.setTimeout(0); }), socket.timeout);
socket.destroy();
