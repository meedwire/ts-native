import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("ColorOpacityIntegerContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 240, height: 220, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(`
    <div id="screen">
      <div id="modern-alpha"></div>
      <div id="opacity-group"><div id="opacity-child"></div></div>
      <span id="label">Green</span>
    </div>
  `);

  scene.css(`
    #screen {
      width: 240px;
      height: 220px;
      padding: 10px;
      box-sizing: border-box;
      background-color: #ffffff;
      color: #102030;
      font-size: 12px;
      line-height: 16px;
    }

    #modern-alpha {
      width: 80px;
      height: 30px;
      opacity: 0.5;
      background-color: #ff0000;
    }

    #opacity-group {
      width: 100px;
      height: 60px;
      opacity: 0.5;
      background-color: #ff0000;
    }

    #opacity-child {
      width: 40px;
      height: 30px;
      background-color: #0000ff;
    }

    #label {
      display: block;
      width: 100px;
      height: 20px;
      color: #008000;
      font-size: 12px;
      line-height: 16px;
    }
  `);

  scene.expectComputedStyle("#screen").toMatch({ width: 240, height: 220, padding: 10, backgroundColor: "#ffffff", color: "#102030" });
  scene.expectComputedStyle("#modern-alpha").toMatch({ width: 80, height: 30, backgroundColor: "#ff0000" });
  scene.expectComputedStyle("#label").toMatch({ color: "#008000", fontSize: 12, lineHeight: 16 });

  scene.expectLayout("#screen").toMatchBox({ x: 0, y: 0, width: 240, height: 220 });
  scene.expectLayout("#modern-alpha").toMatchBox({ x: 10, y: 10, width: 80, height: 30 });
  scene.expectLayout("#opacity-group").toMatchBox({ x: 10, y: 40, width: 100, height: 60 });
  scene.expectLayout("#opacity-child").toMatchBox({ x: 10, y: 40, width: 40, height: 30 });
  scene.expectLayout("#label").toMatchBox({ x: 10, y: 100, width: 100, height: 20 });

  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#screen", color: "#ffffff" },
    { op: "drawRect", selector: "#modern-alpha", color: "#ff000080" },
    { op: "drawRect", selector: "#opacity-group", color: "#ff0000" },
    { op: "drawRect", selector: "#opacity-child", color: "#0000ff" },
    { op: "drawText", selector: "#label", text: "Green", color: "#008000" },
  ]);

  scene.expectHitTest({ x: 15, y: 15 }).toBe("#modern-alpha");
  scene.expectHitTest({ x: 15, y: 45 }).toBe("#opacity-child");
  scene.expectHitTest({ x: 60, y: 80 }).toBe("#opacity-group");
});

console.log("TS_NATIVE_UI_SCENE_COLOR_OPACITY_INTEGER_CONTRACT_DONE");
