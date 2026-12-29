import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { onError, signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// What a handler throws goes to who asked with `onError`, and the page goes on with what was done until then.
let heard: string[] = [], hoarse = false;
const taps = signal(0), told = signal(0);
function expectHeard(expected: string): void {
  const got = heard.join(" | ");
  heard = [];
  if (got !== expected) throw new Error("expected [" + expected + "], got [" + got + "]");
}
const stop = onError((error, during, at) => {
  heard.push(during + " " + (error instanceof Error ? error.name + ": " + error.message : String(error)) + at);
  told.set(told.get() + 1);
  if (hoarse) throw new Error("the listener failed too");
});

function Page() {
  return (
    <div>
      <button id="breaks" onClick={() => { taps.set(taps.get() + 1); throw new RangeError("tap " + String(taps.get())); }}>breaks</button>
      <button id="works" onClick={() => taps.set(taps.get() + 10)}>works</button>
      <p id="taps">{taps}</p><p id="told">{told}</p>
    </div>
  );
}

describeScene("onError", (scene) => {
  scene.env({ platform: "macos", viewport: { width: 320, height: 240 }, backend: "software-reference", inset: 0 });
  scene.css("button { display: block; width: 100px; height: 40px; }");
  scene.root(() => <Page />);

  scene.action("the error of a handler is told once, and the page shows what was done", (action) => {
    action.click("#breaks");
    expectHeard("event RangeError: tap 1");
    action.click("#works");
    expectHeard("");
    if (taps.get() !== 11 || told.get() !== 1) throw new Error("taps " + String(taps.get()) + ", told " + String(told.get()));
  });
  scene.action("a listener that fails is not told of itself", (action) => {
    hoarse = true;
    action.click("#breaks");
    expectHeard("event RangeError: tap 12");
    action.click("#works");
    if (taps.get() !== 22) throw new Error("taps " + String(taps.get()));
  });
  scene.action("who stopped hears nothing", (action) => {
    stop();
    action.click("#breaks");
    expectHeard("");
    if (taps.get() !== 23) throw new Error("taps " + String(taps.get()));
  });
});
console.log("ON_ERROR_DONE");
