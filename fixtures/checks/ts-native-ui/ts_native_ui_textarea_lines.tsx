import { console } from "native:console";
import { signal, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_KEY_DOWN, NTUI_INPUT_KEY_END, NTUI_INPUT_KEY_HOME, NTUI_INPUT_KEY_UP } from "@meedwire/ts-native-ui-test/scene-api";

// A <textarea> over lines with accents and emoji: what is typed, deleted and reached with the arrows, the same compiled and in Bun.
const written = signal("");
const keep = (event: UIPointerEvent): void => { written.set(event.value ?? ""); };

describeScene("SceneTextareaLines", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.5 });
  scene.css("#field { display: block; width: 260px; height: 120px; padding: 0; border: 0; font-size: 16px; line-height: 20px; }");
  scene.root(() => jsx("textarea", { id: "field", value: written, onInput: keep }));

  // What is typed with a mark shows where the caret was, whatever the index of a string counts.
  const say = (step: string): void => { console.log(step + " " + written.get().split("\n").join("|")); };
  scene.action("type three lines", action => {
    action.click("#field");
    action.type("ação 😀 é\nsegunda linha com maçã\nfim");
    say("typed");
  });
  scene.action("up keeps the column", action => {
    action.key(NTUI_INPUT_KEY_UP);
    action.type("^");
    say("up");
    action.key(NTUI_INPUT_KEY_UP);
    action.type("^");
    say("up-again");
    action.key(NTUI_INPUT_KEY_DOWN);
    action.key(NTUI_INPUT_KEY_DOWN);
    action.type("_");
    say("down");
  });
  scene.action("home, end and backspace over a break", action => {
    action.key(NTUI_INPUT_KEY_HOME);
    action.key(NTUI_INPUT_KEY_BACKSPACE);
    say("joined");
    action.key(NTUI_INPUT_KEY_END);
    action.type("!");
    say("end");
  });
  // A paragraph with accents and emoji that wraps by the width: where each visual line begins is found from the bytes of its pieces.
  scene.action("inside a wrapped paragraph", action => {
    action.key(NTUI_INPUT_KEY_DOWN);
    action.type("\nção 😀 é ñandú coração 😀 maçã pêssego àèìòù avião 😀 órgão último");
    action.key(NTUI_INPUT_KEY_UP);
    action.key(NTUI_INPUT_KEY_END);
    action.type("<E>");
    say("wrap-end");
    action.key(NTUI_INPUT_KEY_HOME);
    action.type("<H>");
    say("wrap-home");
    action.key(NTUI_INPUT_KEY_DOWN);
    action.type("<D>");
    say("wrap-down");
    action.key(NTUI_INPUT_KEY_UP);
    action.type("<U>");
    say("wrap-up");
    action.click({ x: 60, y: 90 });
    action.type("<C>");
    say("wrap-click");
  });
});

console.log("SCENE_TEXTAREA_LINES_DONE");
