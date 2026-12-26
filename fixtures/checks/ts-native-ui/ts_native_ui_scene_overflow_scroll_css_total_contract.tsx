import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("OverflowScrollCssTotalContract", scene => {
  scene.env({ platform: "android", viewport: { width: 220, height: 180, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.html(`
    <div id="screen">
      <div id="clip"><div id="wide"></div></div>
      <div id="auto"><div id="tall">Scroll item</div></div>
    </div>
  `);
  scene.css(`
    #screen { width: 220px; height: 180px; background-color: #ffffff; font-size: 10px; line-height: 12px; }
    #clip { width: 80px; height: 40px; overflow: hidden; background-color: #101001; }
    #wide { width: 140px; height: 30px; background-color: #101002; }
    #auto { width: 100px; height: 50px; overflow: auto; background-color: #101003; }
    #tall { width: 100px; height: 120px; background-color: #101004; color: #000000; }
  `);

  scene.expectLayout("#clip").toMatchBox({ x: 0, y: 0, width: 80, height: 40 });
  scene.expectLayout("#wide").toMatchBox({ x: 0, y: 0, width: 140, height: 30 });
  scene.expectLayout("#auto").toMatchBox({ x: 0, y: 40, width: 100, height: 50 });
  scene.expectLayout("#tall").toMatchBox({ x: 0, y: 40, width: 100, height: 120 });
  scene.expectHitTest({ x: 60, y: 20 }).toBe("#wide");
  scene.expectHitTest({ x: 100, y: 20 }).toBe("#screen");
  scene.expectPaint().toContainCommands([{ op: "clipPushRect", selector: "#clip" }, { op: "clipPop" }]);
  scene.expectPaint().toContainCommands([{ op: "clipPushRect", selector: "#auto" }, { op: "clipPop" }]);
  scene.action("scroll-auto", action => {
    action.scroll("#auto", { deltaY: 24 });
    action.expectDispatch().toMatch({ handled: true, target: "#tall", currentTarget: "#auto", handler: "", scrollKey: "#auto", scrollTop: 24 });
  });
});

console.log("TS_NATIVE_UI_SCENE_OVERFLOW_SCROLL_CSS_TOTAL_CONTRACT_DONE");
