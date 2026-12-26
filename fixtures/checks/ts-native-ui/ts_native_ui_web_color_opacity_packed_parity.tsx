import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

function App(): UINode {
  return (
    <div id="root">
      <div id="alpha"></div>
      <div id="group"><div id="child"></div></div>
      <span id="label">Parity</span>
    </div>
  );
}

describeScene("ColorOpacityPackedParity", scene => {
  scene.env({ platform: "android", viewport: { width: 180, height: 120, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <App />);
  scene.css(`
    #root { width: 180px; height: 120px; background-color: #ffffff; }
    #alpha { width: 60px; height: 24px; opacity: 0.25; background-color: rgba(0, 128, 255, 0.5); }
    #group { width: 80px; height: 50px; opacity: 0.5; background-color: #ff0000; }
    #child { width: 30px; height: 20px; background-color: #0000ff; }
    #label { display: block; width: 80px; height: 20px; color: #008000; font-size: 12px; line-height: 16px; }
  `);
  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#alpha", color: "#0080ff20" },
    { op: "drawRect", selector: "#group", color: "#ff0000" },
    { op: "drawRect", selector: "#child", color: "#0000ff" },
    { op: "drawText", selector: "#label", text: "Parity", color: "#008000" },
  ]);
});

console.log("TS_NATIVE_UI_WEB_COLOR_OPACITY_PACKED_PARITY_DONE");
