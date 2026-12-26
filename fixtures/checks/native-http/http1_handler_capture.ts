import { console } from "native:console";

function invoke(handler: () => number): number { return handler(); }
function decrementAndPrefix(): void {
  let value = 5;
  const handler = (): number => {
    const first = value++;
    const second = ++value;
    const third = value--;
    const fourth = --value;
    return first + second + third + fourth;
  };
  if (invoke(handler) !== 24 || invoke(handler) !== 24 || value !== 5) throw new Error("HTTP_HANDLER_PREFIX_POSTFIX");
}
function test(): void {
  let calls = 0;
  const handler = (): number => {
    calls++;
    return calls;
  };
  if (invoke(handler) !== 1 || invoke(handler) !== 2 || calls !== 2) throw new Error("HTTP_HANDLER_CAPTURE");
}
test();
decrementAndPrefix();
console.log("HTTP_HANDLER_CAPTURE_PASS");
