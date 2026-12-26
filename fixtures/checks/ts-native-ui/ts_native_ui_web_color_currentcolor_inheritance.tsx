import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

function App(): UINode {
  return (
    <div id="root">
      <div id="current-bg"></div>
      <span id="label">Inherited</span>
      <div id="override">
        <div id="override-fill"></div>
        <span id="override-label">Override</span>
      </div>
    </div>
  );
}

describeScene("ColorCurrentColorInheritance", scene => {
  scene.env({ platform: "android", viewport: { width: 180, height: 120, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <App />);
  scene.css(`
    #root {
      width: 180px;
      height: 120px;
      padding: 8px;
      box-sizing: border-box;
      background-color: #ffffff;
      color: #224466;
      font-size: 12px;
      line-height: 16px;
    }
    #current-bg { width: 80px; height: 24px; background-color: currentColor; }
    #label { display: block; width: 120px; height: 20px; color: currentColor; font-size: 12px; line-height: 16px; }
    #override { width: 100px; height: 44px; color: #cc3300; }
    #override-fill { width: 80px; height: 20px; background-color: currentColor; }
    #override-label { display: block; width: 100px; height: 20px; color: currentColor; font-size: 12px; line-height: 16px; }
  `);
  scene.expectComputedStyle("#root").toMatch({ width: 180, height: 120, padding: 8, backgroundColor: "#ffffff", color: "#224466" });
  scene.expectLayout("#current-bg").toMatchBox({ x: 8, y: 8, width: 80, height: 24 });
  scene.expectLayout("#label").toMatchBox({ x: 8, y: 32, width: 120, height: 20 });
  scene.expectLayout("#override").toMatchBox({ x: 8, y: 52, width: 100, height: 44 });
  scene.expectLayout("#override-fill").toMatchBox({ x: 8, y: 52, width: 80, height: 20 });
  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#current-bg", color: "#224466" },
    { op: "drawRect", selector: "#override-fill", color: "#cc3300" },
    { op: "drawText", selector: "#label", text: "Inherited", color: "#224466" },
    { op: "drawText", selector: "#override-label", text: "Override", color: "#cc3300" },
  ]);
});

console.log("TS_NATIVE_UI_WEB_COLOR_CURRENTCOLOR_INHERITANCE_DONE");
