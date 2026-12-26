import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// HTML, "implicit submission": Enter in a field presses the button that sends the form it is in, and that button sends it when clicked.
const ENTER = 7;
let said: string[] = [];
function expectSaid(expected: string): void {
  const got = said.join(" ");
  said = [];
  if (got !== expected) throw new Error("expected [" + expected + "], got [" + got + "]");
}
const ready = signal(true);

describeScene("FormSubmit", (scene) => {
  scene.env({ platform: "macos", viewport: { width: 320, height: 480 }, backend: "software-reference", inset: 0 });
  scene.css("input, button { display: block; width: 200px; height: 30px; }");
  scene.root(() => (
    <div id="page" onClick={() => said.push("page")}>
      <form id="account" onSubmit={(event) => said.push("send:" + event.type + ":" + event.currentTarget.id)}>
        <input id="name" />
        <div><input id="key" onSubmit={() => said.push("key")} /></div>
        <input id="box" type="checkbox" onChange={() => said.push("box")} />
        <button id="other" type="button" onClick={() => said.push("other")}>Other</button>
        <button id="save" disabled={!ready.get()} onClick={() => said.push("save")}>Save</button>
        <button id="plain" type="submit"><span id="inside">Send</span></button>
      </form>
      <form id="search" onSubmit={() => said.push("search")}><input id="word" /></form>
      <form id="pair" onSubmit={() => said.push("pair")}><input id="one" /><input id="two" /></form>
      <form id="silent"><input id="alone" onSubmit={() => said.push("alone")} /><button id="mute">Send</button></form>
    </div>
  ));

  scene.action("Enter presses the first button that sends", (action) => {
    action.click("#name");
    said = [];
    action.key(ENTER);
    expectSaid("save send:submit:account");
    action.click("#key");
    said = [];
    action.key(ENTER);
    expectSaid("key save send:submit:account");
  });
  scene.action("a click on a button that sends, and on what does not", (action) => {
    action.click("#save");
    expectSaid("save send:submit:account");
    action.click("#inside");
    expectSaid("send:submit:account");
    action.click("#other");
    expectSaid("other");
    action.click("#box");
    expectSaid("box");
  });
  scene.action("with that button disabled nothing is sent", (action) => {
    ready.set(false);
    action.click("#name");
    said = [];
    action.key(ENTER);
    expectSaid("");
    action.click("#save");
    expectSaid("");
  });
  scene.action("with no button, only a field that is alone sends", (action) => {
    action.click("#word");
    said = [];
    action.key(ENTER);
    expectSaid("search");
    action.click("#two");
    said = [];
    action.key(ENTER);
    expectSaid("");
  });
  scene.action("a form that hears nothing", (action) => {
    action.click("#alone");
    said = [];
    action.key(ENTER);
    expectSaid("alone");
  });
});
console.log("FORM_SUBMIT_DONE");
