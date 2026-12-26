// Atributos de campo do W3C: `onInput` a cada tecla e `onChange` so na saida e so com o valor mudado, `maxlength`, `type=password`, `readonly`,
// `disabled`, e o Tab na ordem do documento.
import "native:string";
import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_KEY_TAB, NTUI_INPUT_MOD_SHIFT, describeScene, ntuiInputFocusedKey, ntuiInputHasSelection } from "@meedwire/ts-native-ui-test/scene-api";

let typed = "", changed = "";
function same(what: string, got: string, want: string): void { if (got !== want) throw new Error(what + ": got '" + got + "' want '" + want + "'"); }

describeScene("InputAttributes", scene => {
  scene.env({ viewport: { width: 320, height: 200, density: 1 } });
  scene.css(`input { display: block; width: 300px; height: 30px; padding: 0; border: 0; font-size: 14px; }`);
  scene.root(() => (
    <div id="root">
      <input id="text" maxLength={5} onInput={(event) => { typed += event.value + ";"; }} onChange={(event) => { changed += event.value + ";"; }} />
      <input id="secret" type="password" />
      <input id="fixed" readOnly={true} value="fixed" />
      <input id="dead" disabled={true} />
    </div>
  ));
  scene.action("typing tells the input, leaving tells the change, once", action => {
    action.click("#text");
    action.type("a");
    action.type("b");
    same("input", typed, "a;ab;");
    same("change while typing", changed, "");
    action.paste("cdefgh");
    action.expectText("#text").toHaveLines([{ text: "abcde" }]);
    action.type("x");
    action.expectText("#text").toHaveLines([{ text: "abcde" }]);
    action.click("#dead");
    same("change", changed, "abcde;");
    action.click("#text");
    action.click("#dead");
    same("change without a new value", changed, "abcde;");
  });
  scene.action("a password never reaches the drawing", action => {
    action.click("#secret");
    action.type("hunter2");
    action.expectText("#secret").toHaveLines([{ text: "•••••••" }]);
    action.key(NTUI_INPUT_KEY_BACKSPACE);
    action.expectText("#secret").toHaveLines([{ text: "••••••" }]);
  });
  scene.action("a read-only field takes the focus and no edit", action => {
    action.click("#fixed");
    same("focus", ntuiInputFocusedKey(), "#fixed");
    action.type("z");
    action.key(NTUI_INPUT_KEY_BACKSPACE);
    action.expectText("#fixed").toHaveLines([{ text: "fixed" }]);
  });
  scene.action("Tab goes through the fields that are not disabled and back", action => {
    action.click("#text");
    action.key(NTUI_INPUT_KEY_TAB);
    same("Tab", ntuiInputFocusedKey(), "#secret");
    action.keyWithModifiers(NTUI_INPUT_KEY_TAB, NTUI_INPUT_MOD_SHIFT);
    same("Shift+Tab", ntuiInputFocusedKey(), "#text");
    if (!ntuiInputHasSelection()) throw new Error("Tab chooses what is in the field");
    action.keyWithModifiers(NTUI_INPUT_KEY_TAB, NTUI_INPUT_MOD_SHIFT);
    same("Shift+Tab over the disabled one", ntuiInputFocusedKey(), "#fixed");
  });
});

console.log("TS_NATIVE_UI_SCENE_INPUT_ATTRIBUTES_DONE");
