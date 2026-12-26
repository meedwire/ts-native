import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("SceneSelectorStrictness", scene => {
  scene.env({ platform: "android", viewport: { width: 160, height: 120, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="root">
      <span class="item">A</span>
      <span class="item">B</span>
    </div>
  `);
  scene.css(`
    #root { width: 160px; height: 120px; }
    .item { width: 40px; height: 20px; font-size: 12px; line-height: 20px; }
  `);

  scene.expectFailure("missing selector", fail => {
    fail.expectLayout("#missing").toMatchBox({ x: 0, y: 0, width: 1, height: 1 });
  }).toContain(["selector", "#missing"]);

  scene.expectFailure("ambiguous selector", fail => {
    fail.expectLayout(".item").toMatchBox({ x: 0, y: 0, width: 40, height: 20 });
  }).toContain(["selector", "item"]);
});

console.log("TS_NATIVE_UI_SCENE_DESCRIBE_API_SELECTOR_STRICTNESS_DONE");
