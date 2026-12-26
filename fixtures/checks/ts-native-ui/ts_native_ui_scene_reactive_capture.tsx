import "native:string";
import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `{signal.get() ? ... : null}` runs in a function of its own. The functions inside it use variables of the component that nothing else in the
// expression names (`form`): the compiler did not see them ("Unresolved identifier").
const open = signal(true);
const chosen = signal("none");
interface Form { digits: number }

function Choices(): UINode {
  const form: Form = { digits: 6 }, unit = " digits";
  return (
    <div id="root">
      {open.get() ? <div>{[6, 8].map((digits) => (
        <div key={digits} id={"digits-" + digits} className="row" onClick={() => chosen.set(digits + unit)}>{form.digits === digits ? "on" : "off"}</div>
      ))}</div> : null}
      <div id="chosen" className="row">{chosen.get()}</div>
      <div id="toggle" className="row" onClick={() => open.set(!open.get())}>toggle</div>
    </div>
  );
}

describeScene("SceneReactiveCapture", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.5 });
  scene.css("#root { width: 300px; } .row { height: 20px; font-size: 14px; line-height: 20px; }");
  scene.root(() => <Choices />);
  scene.expectText("#digits-6").toHaveLines([{ text: "on", height: 20 }]);
  scene.expectText("#digits-8").toHaveLines([{ text: "off", height: 20 }]);
  scene.action("the click of a row made inside", action => {
    action.click("#digits-8");
    action.expectText("#chosen").toHaveLines([{ text: "8 digits", height: 20 }]);
  });
  scene.action("made again after it left", action => {
    action.click("#toggle");
    action.click("#toggle");
    action.click("#digits-6");
    action.expectText("#chosen").toHaveLines([{ text: "6 digits", height: 20 }]);
  });
});

console.log("SCENE_REACTIVE_CAPTURE_DONE");
