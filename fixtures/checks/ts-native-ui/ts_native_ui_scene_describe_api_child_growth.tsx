import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("SceneChildGrowth", scene => {
  scene.env({ platform: "android", viewport: { width: 220, height: 160, density: 1 }, backend: "software-reference" });
  scene.html(`
    <div id="card">
      <span id="one">One</span>
      <span id="two">Two</span>
      <span id="three">Three</span>
    </div>
  `);
  scene.css(`
    #card {
      display: flex;
      flex-direction: column;
      width: 120px;
      height: auto;
      padding: 10px;
      gap: 6px;
      box-sizing: border-box;
      background-color: #18181b;
    }
    #one, #two, #three {
      width: 100px;
      height: 20px;
      font-size: 12px;
      line-height: 20px;
      color: #ffffff;
    }
  `);

  scene.expectComputedStyle("#card").toMatch({ display: "flex", width: 120, padding: 10, gap: 6, backgroundColor: "#18181b" });
  scene.expectLayout("#card").toMatchBox({ x: 0, y: 0, width: 120, height: 92 });
  scene.expectLayout("#one").toMatchBox({ x: 10, y: 10, width: 100, height: 20 });
  scene.expectLayout("#two").toMatchBox({ x: 10, y: 36, width: 100, height: 20 });
  scene.expectLayout("#three").toMatchBox({ x: 10, y: 62, width: 100, height: 20 });
});

console.log("TS_NATIVE_UI_SCENE_DESCRIBE_API_CHILD_GROWTH_DONE");
