import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

function App(): UINode {
  return (
    <div id="root">
      <span id="label" value="Parity" />
    </div>
  );
}

describeScene("SceneLogicalPackedParity", scene => {
  scene.env({ platform: "android", viewport: { width: 180, height: 96, density: 1 }, backend: "software-reference" });
  scene.root(() => (
    <div id="root">
      <span id="label" value="Parity" />
    </div>
  ));
  scene.css(`
    #root { width: 180px; height: 96px; padding: 10px; box-sizing: border-box; background-color: #111827; }
    #label { display: block; width: 120px; height: 24px; color: #ffffff; font-size: 14px; line-height: 24px; }
  `);
  scene.expectPaint().toContainCommands([{ op: "drawText", selector: "#label", text: "Parity" }]);
});

console.log("TS_NATIVE_UI_SCENE_DESCRIBE_API_LOGICAL_PACKED_PARITY_DONE");
