import { console } from "native:console";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("SceneImagePaintHit", scene => {
  scene.env({ platform: "android", viewport: { width: 180, height: 120, density: 1 }, backend: "software-reference" });
  scene.assets({ "thumb.png": fixture.image({ width: 64, height: 64, fill: "#c46a2b" }) });
  scene.html(`
    <div id="row">
      <img id="thumb" src="thumb.png" />
      <span id="label">Image</span>
    </div>
  `);
  scene.css(`
    #row { display: flex; flex-direction: row; width: 160px; height: 80px; padding: 8px; gap: 8px; box-sizing: border-box; background-color: #0f172a; }
    #thumb { width: 64px; height: 64px; border-radius: 12px; }
    #label { width: 72px; height: 24px; font-size: 14px; line-height: 24px; color: #ffffff; }
  `);

  scene.expectLayout("#thumb").toMatchBox({ x: 8, y: 8, width: 64, height: 64 });
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#thumb", src: "thumb.png", radius: 12 },
    { op: "drawText", selector: "#label", text: "Image" },
  ]);
  scene.expectHitTest({ x: 20, y: 20 }).toBe("#thumb");
  scene.expectHitTest({ x: 90, y: 18 }).toBe("#label");
});

console.log("TS_NATIVE_UI_SCENE_DESCRIBE_API_IMAGE_PAINT_HIT_DONE");
