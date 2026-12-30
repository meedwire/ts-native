import { console } from "native:console";
import { readFileSync } from "native:fs";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { Modal, Pressable, View } from "@meedwire/ts-native-ui-react-native";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// A modal, compiled: where it is, what it lets through, how it is asked to close. The numbers are the ones of `showModal()` in Chrome.
const ESCAPE = 9;

describeScene("A modal dialog", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ffffff; }
    #holder { width: 50px; height: 30px; overflow: hidden; opacity: 0.5; transform: translateX(20px); }
    #behind { position: absolute; inset: 0; z-index: 9; background: #0000ff; }
    .in { width: 40px; height: 20px; }
  `);
  const on = signal(false), asked = signal(0), behind = signal(0);
  const Dialog = () => <dialog id="dialog" open={on.get()} modal closedBy="any" onClose={() => { asked.set(asked.get() + 1); on.set(false); }}><div className="in" /></dialog>;
  scene.root(() => (
    <div id="page">
      <div id="holder"><Dialog /></div>
      <div id="behind" onClick={() => { behind.set(behind.get() + 1); on.set(true); }} />
      <p id={`asked${asked.get()}-${behind.get()}`} />
    </div>
  ));
  scene.action("it opens over everything, in the middle of the window", action => {
    action.click({ x: 10, y: 10 });
    action.expectPixelToBeColor(5, 5, "#0000e5");
    action.expectPixelToBeColor(62, 52, "#000000");
    action.expectPixelToBeColor(100, 80, "#ffffff");
    action.expectHitTestToBe({ x: 5, y: 5 }, "#dialog");
  });
  scene.action("Escape asks", action => { action.key(ESCAPE); });
  scene.expectPixel(100, 80).toBeColor("#0000ff");
  scene.expectLayout("#asked1-1").toMatchBox({ x: 0, y: 46, width: 200, height: 0 });
  scene.action("a click beside it asks, and is not of the page", action => { action.click({ x: 10, y: 10 }); action.click({ x: 10, y: 10 }); });
  scene.expectPixel(100, 80).toBeColor("#0000ff");
  scene.expectLayout("#asked2-2").toMatchBox({ x: 0, y: 46, width: 200, height: 0 });
});

describeScene("Modal of React Native", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(readFileSync("packages/ts-native-ui-react-native/src/style.css", "utf8") + "#page { width: 200px; height: 160px; background: #00ff00; } #sheet { height: 60px; margin-top: 100px; background: #ff0000; }");
  const on = signal(false), said = signal("");
  const say = (what: string): void => { said.set(said.get() + what); };
  const Sheet = () => (
    <Modal visible={on.get()} transparent animationType="slide" onRequestClose={() => { say("request-"); on.set(false); }} onShow={() => say("show-")} onDismiss={() => say("dismiss-")}>
      <View nativeID="sheet" />
    </Modal>
  );
  scene.root(() => <View nativeID="page"><Pressable style={{ height: 50 }} onPress={() => on.set(true)} /><Sheet /><p id={"said-" + said.get()} /></View>);
  scene.action("it slides in from below", action => {
    action.click({ x: 10, y: 10 });
    action.expectPixelToBeColor(100, 150, "#00ff00");
    action.advanceTime(400);
    action.expectPixelToBeColor(100, 150, "#ff0000");
    action.expectPixelToBeColor(100, 50, "#00ff00");
  });
  scene.action("and out", action => {
    action.key(ESCAPE);
    action.advanceTime(100);
    action.advanceTime(400);
    action.advanceTime(16);
    action.expectPixelToBeColor(100, 150, "#00ff00");
  });
  scene.expectLayout("#said-show-request-dismiss-").toMatchBox({ x: 0, y: 66, width: 200, height: 0 });
});

console.log("TS_NATIVE_UI_MODAL_DONE");
