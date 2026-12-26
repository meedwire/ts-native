import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// A width in calc() with a percentage, on the item of a flex container that wraps, inside a column that stretches it. The numbers are Chrome's.

describeScene("FlexCalcContract", scene => {
  scene.env({ platform: "android", viewport: { width: 360, height: 600, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.html(`
    <div id="page">
      <div id="wrap"><button id="a"><div>one</div></button><button id="b"><div>two</div></button><button id="c"><div>three</div></button></div>
      <div id="line"><div id="d"></div><div id="e"></div></div>
    </div>
  `);
  scene.css(`
    * { box-sizing: border-box; }
    #page { display: flex; flex-direction: column; gap: 20px; width: 360px; padding: 20px; }
    #wrap { display: flex; flex-wrap: wrap; gap: 12px; }
    #a, #b, #c { width: calc(50% - 6px); height: 50px; padding: 14px 16px; border: 2px solid #ffffff; }
    #line { display: flex; }
    #d { width: calc(50% - 6px); height: 10px; }
    #e { flex-basis: calc(25% + 10px); height: 10px; }
  `);
  scene.expectLayout("#a").toMatchBox({ x: 20, y: 20, width: 154, height: 50 });
  scene.expectLayout("#b").toMatchBox({ x: 186, y: 20, width: 154, height: 50 });
  scene.expectLayout("#c").toMatchBox({ x: 20, y: 82, width: 154, height: 50 });
  scene.expectLayout("#d").toMatchBox({ x: 20, y: 152, width: 154, height: 10 });
  scene.expectLayout("#e").toMatchBox({ x: 174, y: 152, width: 90, height: 10 });
});

console.log("SCENE_FLEX_CALC_CONTRACT_DONE");
