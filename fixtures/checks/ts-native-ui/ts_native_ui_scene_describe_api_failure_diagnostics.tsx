import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("SceneFailureDiagnostics", scene => {
  scene.env({ platform: "android", viewport: { width: 120, height: 80, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="box">Diag</div>`);
  scene.css(`
    #box {
      width: 80px;
      height: 24px;
      background-color: #112233;
      color: #ffffff;
      font-size: 12px;
      line-height: 24px;
    }
  `);

  scene.expectFailure("layout box diagnostic", fail => {
    fail.expectLayout("#box").toMatchBox({ x: 3, y: 0, width: 80, height: 24 });
  }).toContain(["#box", "box", "esperado", "recebido"]);

  scene.expectFailure("style diagnostic", fail => {
    fail.expectComputedStyle("#box").toMatch({ backgroundColor: "#000000" });
  }).toContain(["#box", "computedStyle", "backgroundColor"]);
});

console.log("TS_NATIVE_UI_SCENE_DESCRIBE_API_FAILURE_DIAGNOSTICS_DONE");
