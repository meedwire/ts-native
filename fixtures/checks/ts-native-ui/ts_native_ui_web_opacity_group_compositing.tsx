import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

function App(): UINode {
  return (
    <div id="root">
      <div id="group"><div id="child"></div></div>
      <div id="sibling"></div>
    </div>
  );
}

describeScene("OpacityGroupCompositing", scene => {
  scene.env({ platform: "android", viewport: { width: 160, height: 120, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <App />);
  scene.css(`
    #root { width: 160px; height: 120px; background-color: #ffffff; }
    #group { width: 80px; height: 50px; opacity: 0.5; background-color: #ff0000; }
    #child { width: 40px; height: 30px; background-color: #0000ff; }
    #sibling { width: 80px; height: 30px; opacity: 0.25; background-color: #00ff00; }
  `);
  scene.expectLayout("#root").toMatchBox({ x: 0, y: 0, width: 160, height: 120 });
  scene.expectLayout("#group").toMatchBox({ x: 0, y: 0, width: 80, height: 50 });
  scene.expectLayout("#child").toMatchBox({ x: 0, y: 0, width: 40, height: 30 });
  scene.expectLayout("#sibling").toMatchBox({ x: 0, y: 50, width: 80, height: 30 });
  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#root", color: "#ffffff" },
    { op: "drawRect", selector: "#group", color: "#ff0000" },
    { op: "drawRect", selector: "#child", color: "#0000ff" },
    { op: "drawRect", selector: "#sibling", color: "#00ff0040" },
  ]);
});

console.log("TS_NATIVE_UI_WEB_OPACITY_GROUP_COMPOSITING_DONE");
