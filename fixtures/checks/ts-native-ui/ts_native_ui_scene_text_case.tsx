import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { computed, signal, type Signal, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `text-transform` that comes and goes after the text is on the page: by the class of the element or of one around it, whoever changes it, and by a state.
const up = signal(false), name = signal(""), text = signal("hello you");
const by: Signal<string> = computed(() => up.get() ? "up" : "");
function set(on: boolean): void { up.set(on); name.set(on ? "up" : ""); }
function Again(): UINode { return <div id="again" className={up.get() ? "up" : ""}>hello you</div>; }

describeScene("Letters in another case", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 420, density: 1 }, backend: "software-reference", inset: 0 });
  // The box of each is as wide as its letters: one that changed the letters and not the width is wrong too.
  scene.css("#page { width: 360px; font-size: 16px; } #page div { width: fit-content; } #page .up, #press:active, #list:active .name { text-transform: uppercase; } #room { height: 20px; }");
  scene.root(() => (
    <div id="page">
      <div id="small">hello you</div><div id="big">HELLO YOU</div>
      <div id="signal" className={name}>hello you</div><div id="computed" className={by}>hello you</div><Again />
      <div id="told" className={name}>{text}</div>
      <div id="around" className={name}><i id="deep">hello you</i></div>
      <div id="press">hello you</div>
      <div id="list"><div id="room" /><div id="row" className="name">{text}</div></div>
    </div>
  ));
  const own = ["#signal", "#computed", "#again", "#told"];
  scene.action("upper case", action => {
    set(true); action.advanceTime(16);
    for (const id of own) action.expectText(id).toHaveLines([{ text: "HELLO YOU" }]);
    action.expectText("#deep").toHaveLines([{ text: "HELLO YOU" }]);
    text.set("bye you"); action.advanceTime(16);
    action.expectText("#told").toHaveLines([{ text: "BYE YOU" }]);
  });
  scene.action("and back", action => {
    text.set("hello you"); set(false); action.advanceTime(16);
    for (const id of own) action.expectText(id).toHaveLines([{ text: "hello you" }]);
    action.expectText("#deep").toHaveLines([{ text: "hello you" }]);
  });
  scene.action("a state", action => {
    action.expectLayout("#press").toMatchBox({ x: 0, y: 147, width: 64.813, height: 21 });
    action.finger("down", "#press"); action.advanceTime(200);
    action.expectText("#press").toHaveLines([{ text: "HELLO YOU" }]);
    action.expectLayout("#press").toMatchBox({ x: 0, y: 147, width: 84.016, height: 21 });
    action.finger("up", "#press"); action.advanceTime(200);
    action.expectText("#press").toHaveLines([{ text: "hello you" }]);
  });
  scene.action("a state of one around it", action => {
    action.finger("down", "#room"); action.advanceTime(200);
    action.expectText("#row").toHaveLines([{ text: "HELLO YOU" }]);
    action.finger("up", "#room"); action.advanceTime(200);
    action.expectText("#row").toHaveLines([{ text: "hello you" }]);
  });
});

console.log("TS_NATIVE_UI_SCENE_TEXT_CASE_DONE");
