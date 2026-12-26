// Um erro no codigo do app (no toque ou num efeito) nao derruba a pagina: o que ja mudou aparece e o proximo toque funciona.
import { console } from "native:console";
import { effect, signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const label = signal("start");
const other = signal(0);
const breaks = signal(false);
effect(() => { if (breaks.get()) throw new Error("effect boom"); });

describeScene("HandlerThrows", scene => {
  scene.env({ viewport: { width: 240, height: 120, density: 1 } });
  scene.css(`button { display: block; width: 200px; height: 30px; padding: 0; border: 0; font-size: 16px; line-height: 20px; }`);
  scene.root(() => (
    <div id="root">
      <button id="handler" onClick={() => { label.set("changed"); throw new Error("handler boom"); }}>{label}</button>
      <button id="effect" onClick={() => { breaks.set(true); label.set("after effect"); }}>effect</button>
      <button id="next" onClick={() => { other.set(other.get() + 1); }}>{other}</button>
    </div>
  ));
  scene.action("an error in a handler", action => {
    action.click("#handler");
    action.expectText("#handler").toHaveLines([{ text: "changed" }]);
    action.click("#next");
    action.expectText("#next").toHaveLines([{ text: "1" }]);
  });
  scene.action("an error in an effect", action => {
    action.click("#effect");
    action.expectText("#handler").toHaveLines([{ text: "after effect" }]);
    action.click("#next");
    action.expectText("#next").toHaveLines([{ text: "2" }]);
  });
});

console.log("TS_NATIVE_UI_SCENE_HANDLER_THROWS_DONE");
