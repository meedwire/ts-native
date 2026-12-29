import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { focusOn, onKey, signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// The shortcuts of an app: `onKey` hears a key before what it does by itself, and lives as long as the component that called it.
const RIGHT = 4, ENTER = 7, ESCAPE = 9, SHIFT = 1, META = 8;
let said: string[] = [];
function expectSaid(expected: string): void {
  const got = said.join(" ");
  said = [];
  if (got !== expected) throw new Error("expected [" + expected + "], got [" + got + "]");
}
const at = signal(0), sheet = signal(false), text = signal("");

function Sheet() {
  onKey((press) => {
    if (press.key !== "Escape") return false;
    said.push("sheet");
    sheet.set(false);
    return true;
  }, 1);
  return <p id="sheet">sheet</p>;
}
function Page() {
  onKey((press) => {
    if (press.key === "ArrowRight" && !press.typing) { at.set(at.get() + 1); return true; }
    if (press.key === "f") { focusOn("#name"); return true; }
    if (press.key === "Enter" && press.meta) { said.push("send"); return true; }
    if (press.key === "/" || press.key === "s") { said.push(press.key + (press.meta ? "+meta" : "") + (press.shift ? "+shift" : "")); return true; }
    if (press.key === "Escape") { said.push(press.typing ? "page typing" : "page"); return false; }
    return false;
  });
  return <div id="page"><p id="at">{at}</p><input id="name" value={text} onInput={(event) => text.set(event.value ?? "")} />{sheet.get() ? <Sheet /> : null}</div>;
}

describeScene("Keys", (scene) => {
  scene.env({ platform: "macos", viewport: { width: 320, height: 480 }, backend: "software-reference", inset: 0 });
  scene.css("input { display: block; width: 200px; height: 30px; }");
  scene.root(() => <Page />);

  scene.action("with nothing in focus, arrows and letters are of the app", (action) => {
    action.key(RIGHT);
    action.key(RIGHT);
    action.type("/");
    expectSaid("/");
    if (at.get() !== 2) throw new Error("the arrows moved to " + String(at.get()));
  });
  scene.action("the higher layer is asked first, and leaves with its component", (action) => {
    sheet.set(true);
    action.key(ESCAPE);
    expectSaid("sheet");
    action.key(ESCAPE);
    expectSaid("page");
  });
  scene.action("in a field the letters are of the field, and the shortcuts still of the app", (action) => {
    action.click("#name");
    action.type("/s");
    expectSaid("");
    if (text.get() !== "/s") throw new Error("the field has [" + text.get() + "]");
    action.keyWithModifiers(ENTER, META);
    action.keyWithModifiers(0x53, META + SHIFT);
    expectSaid("send s+meta+shift");
    action.key(RIGHT);
    if (at.get() !== 2) throw new Error("an arrow in the field moved the page");
    action.key(ESCAPE);
    expectSaid("page typing");
    action.type("f");
    action.type("f");
    if (text.get() !== "/sf") throw new Error("after focusOn the field has [" + text.get() + "]");
  });
});
console.log("KEYS_DONE");
