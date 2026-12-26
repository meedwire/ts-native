import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("DimensionsIntegerContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(`
    <div id="screen">
      <div id="fixed">Fixed</div>
      <div id="zero-case"><div id="zero-box"></div></div>
      <div id="percent-full"><div id="percent-full-child"></div></div>
      <div id="percent-padded"><div id="percent-padded-child"></div></div>
      <div id="height-full"><div id="height-full-child"></div></div>
      <div id="percent-half"><div id="percent-half-child"></div></div>
      <div id="viewport-units"></div>
      <div id="padding-one"><div id="padding-one-child"></div></div>
      <div id="padding-two"><div id="padding-two-child"></div></div>
      <div id="padding-three"><div id="padding-three-child"></div></div>
      <div id="padding-four"><div id="padding-four-child"></div></div>
      <div id="padding-sides"><div id="padding-sides-child"></div></div>
      <div id="padding-percent"><div id="padding-percent-child"></div></div>
      <div id="margin-one"></div>
      <div id="margin-two"></div>
      <div id="margin-three"></div>
      <div id="margin-four"></div>
      <div id="margin-sides"></div>
      <div id="margin-percent"></div>
      <div id="content-box"><div id="content-box-child"></div></div>
      <div id="border-box"><div id="border-box-child"></div></div>
      <div id="minmax-case">
        <div id="min-width-box"></div>
        <div id="max-width-box"></div>
        <div id="min-percent-box"></div>
        <div id="max-percent-box"></div>
        <div id="min-wins-box"></div>
        <div id="min-height-box"></div>
        <div id="max-height-box"></div>
      </div>
      <div id="auto-width-box"></div>
      <div id="auto-height-block"><div id="auto-height-a"></div><div id="auto-height-b"></div></div>
      <div id="auto-text">Text</div>
      <div id="auto-flex"><div id="auto-flex-child"><span id="auto-flex-a"></span><span id="auto-flex-b"></span></div></div>
      <div id="overflow-parent"><div id="overflow-child"></div></div>
      <div id="nested-outer"><div id="nested-inner"><div id="nested-leaf"></div></div></div>
      <div id="after-nested"></div>
    </div>
  `);

  scene.css(`
    #screen {
      display: block;
      width: 300px;
      height: 1400px;
      padding: 10px;
      box-sizing: border-box;
      background-color: #101010;
      color: #ffffff;
      font-size: 10px;
      line-height: 12px;
    }

    #fixed {
      width: 120px;
      height: 40px;
      background-color: #101001;
      color: #ffffff;
      font-size: 10px;
      line-height: 12px;
    }

    #zero-case {
      width: 120px;
      height: 30px;
      background-color: #101002;
    }
    #zero-box {
      width: 0;
      height: 0;
      background-color: #101003;
    }

    #percent-full {
      width: 200px;
      height: 50px;
      background-color: #101004;
    }
    #percent-full-child {
      width: 100%;
      height: 20px;
      background-color: #101005;
    }

    #percent-padded {
      width: 220px;
      height: 60px;
      padding: 10px;
      box-sizing: border-box;
      background-color: #101006;
    }
    #percent-padded-child {
      width: 100%;
      height: 20px;
      background-color: #101007;
    }

    #height-full {
      width: 100px;
      height: 80px;
      background-color: #101008;
    }
    #height-full-child {
      width: 30px;
      height: 100%;
      background-color: #101009;
    }

    #percent-half {
      width: 200px;
      height: 80px;
      background-color: #10100a;
    }
    #percent-half-child {
      width: 50%;
      height: 50%;
      background-color: #10100b;
    }

    #viewport-units {
      width: 50vw;
      height: 10vh;
      background-color: #10100c;
    }

    #padding-one {
      width: 100px;
      height: 20px;
      padding: 10px;
      background-color: #10100d;
    }
    #padding-one-child {
      width: 20px;
      height: 10px;
      background-color: #10100e;
    }

    #padding-two {
      width: 100px;
      height: 20px;
      padding: 5px 15px;
      background-color: #10100f;
    }
    #padding-two-child {
      width: 20px;
      height: 10px;
      background-color: #101020;
    }

    #padding-three {
      width: 100px;
      height: 20px;
      padding: 4px 8px 12px;
      background-color: #101021;
    }
    #padding-three-child {
      width: 20px;
      height: 10px;
      background-color: #101022;
    }

    #padding-four {
      width: 100px;
      height: 20px;
      padding: 1px 2px 3px 4px;
      background-color: #101023;
    }
    #padding-four-child {
      width: 20px;
      height: 10px;
      background-color: #101024;
    }

    #padding-sides {
      width: 100px;
      height: 20px;
      padding-top: 6px;
      padding-right: 8px;
      padding-bottom: 10px;
      padding-left: 12px;
      background-color: #101025;
    }
    #padding-sides-child {
      width: 20px;
      height: 10px;
      background-color: #101026;
    }

    #padding-percent {
      width: 100px;
      height: 20px;
      padding: 10% 5%;
      background-color: #101027;
    }
    #padding-percent-child {
      width: 20px;
      height: 10px;
      background-color: #101028;
    }

    #margin-one {
      width: 100px;
      height: 20px;
      margin: 10px;
      background-color: #101029;
    }
    #margin-two {
      width: 100px;
      height: 20px;
      margin: 5px 15px;
      background-color: #10102a;
    }
    #margin-three {
      width: 100px;
      height: 20px;
      margin: 4px 8px 12px;
      background-color: #10102b;
    }
    #margin-four {
      width: 100px;
      height: 20px;
      margin: 1px 2px 3px 4px;
      background-color: #10102c;
    }
    #margin-sides {
      width: 100px;
      height: 20px;
      margin-top: 6px;
      margin-right: 8px;
      margin-bottom: 10px;
      margin-left: 12px;
      background-color: #10102d;
    }
    #margin-percent {
      width: 100px;
      height: 20px;
      margin: 10% 5%;
      background-color: #10102e;
    }

    #content-box {
      width: 100px;
      height: 20px;
      padding: 10px;
      border-width: 5px;
      border-style: solid;
      border-color: #404040;
      box-sizing: content-box;
      background-color: #10102f;
    }
    #content-box-child {
      width: 20px;
      height: 10px;
      background-color: #101030;
    }

    #border-box {
      width: 130px;
      height: 50px;
      padding: 10px;
      border-width: 5px;
      border-style: solid;
      border-color: #404040;
      box-sizing: border-box;
      background-color: #101031;
    }
    #border-box-child {
      width: 20px;
      height: 10px;
      background-color: #101032;
    }

    #minmax-case {
      width: 220px;
      height: 170px;
      background-color: #101033;
    }
    #min-width-box {
      width: 40px;
      min-width: 80px;
      height: 20px;
      background-color: #101034;
    }
    #max-width-box {
      width: 120px;
      max-width: 70px;
      height: 20px;
      background-color: #101035;
    }
    #min-percent-box {
      width: 40px;
      min-width: 50%;
      height: 20px;
      background-color: #101036;
    }
    #max-percent-box {
      width: 200px;
      max-width: 50%;
      height: 20px;
      background-color: #101037;
    }
    #min-wins-box {
      width: 60px;
      min-width: 160px;
      max-width: 100px;
      height: 20px;
      background-color: #101038;
    }
    #min-height-box {
      width: 50px;
      height: 20px;
      min-height: 40px;
      background-color: #101039;
    }
    #max-height-box {
      width: 50px;
      height: 80px;
      max-height: 30px;
      background-color: #10103a;
    }

    #auto-width-box {
      width: auto;
      height: 20px;
      background-color: #10103b;
    }

    #auto-height-block {
      width: 150px;
      height: auto;
      padding: 5px;
      background-color: #10103c;
    }
    #auto-height-a {
      width: 30px;
      height: 20px;
      background-color: #10103d;
    }
    #auto-height-b {
      width: 40px;
      height: 30px;
      margin-top: 5px;
      background-color: #10103e;
    }

    #auto-text {
      width: 100px;
      height: auto;
      padding: 4px;
      background-color: #10103f;
      color: #ffffff;
      font-size: 10px;
      line-height: 12px;
    }

    #auto-flex {
      width: 160px;
      height: auto;
      padding: 5px;
      background-color: #101040;
    }
    #auto-flex-child {
      display: flex;
      width: 100%;
      height: 30px;
      gap: 10px;
      background-color: #101041;
    }
    #auto-flex-a,
    #auto-flex-b {
      display: block;
      width: 20px;
      height: 30px;
      background-color: #101042;
    }

    #overflow-parent {
      width: 100px;
      height: 30px;
      background-color: #101043;
    }
    #overflow-child {
      width: 160px;
      height: 20px;
      background-color: #101044;
    }

    #nested-outer {
      width: 250px;
      height: 70px;
      padding: 5px;
      border-width: 5px;
      border-style: solid;
      border-color: #404040;
      box-sizing: border-box;
      background-color: #101045;
    }
    #nested-inner {
      width: 100%;
      height: 40px;
      padding: 5px;
      border-width: 5px;
      border-style: solid;
      border-color: #505050;
      box-sizing: border-box;
      background-color: #101046;
    }
    #nested-leaf {
      width: 100%;
      height: 10px;
      background-color: #101047;
    }
    #after-nested {
      width: 280px;
      height: 20px;
      background-color: #101048;
    }
  `);

  scene.expectComputedStyle("#screen").toMatch({ display: "block", width: 300, height: 1400, padding: 10, backgroundColor: "#101010" });
  scene.expectComputedStyle("#fixed").toMatch({ width: 120, height: 40, backgroundColor: "#101001" });
  scene.expectComputedStyle("#padding-one").toMatch({ width: 120, height: 40, padding: 10, backgroundColor: "#10100d" });

  scene.expectLayout("#screen").toMatchBox({ x: 0, y: 0, width: 300, height: 1400 });
  scene.expectLayout("#fixed").toMatchBox({ x: 10, y: 10, width: 120, height: 40 });
  scene.expectLayout("#zero-case").toMatchBox({ x: 10, y: 50, width: 120, height: 30 });
  scene.expectLayout("#zero-box").toMatchBox({ x: 10, y: 50, width: 0, height: 0 });
  scene.expectLayout("#percent-full").toMatchBox({ x: 10, y: 80, width: 200, height: 50 });
  scene.expectLayout("#percent-full-child").toMatchBox({ x: 10, y: 80, width: 200, height: 20 });
  scene.expectLayout("#percent-padded").toMatchBox({ x: 10, y: 130, width: 220, height: 60 });
  scene.expectLayout("#percent-padded-child").toMatchBox({ x: 20, y: 140, width: 200, height: 20 });
  scene.expectLayout("#height-full").toMatchBox({ x: 10, y: 190, width: 100, height: 80 });
  scene.expectLayout("#height-full-child").toMatchBox({ x: 10, y: 190, width: 30, height: 80 });
  scene.expectLayout("#percent-half").toMatchBox({ x: 10, y: 270, width: 200, height: 80 });
  scene.expectLayout("#percent-half-child").toMatchBox({ x: 10, y: 270, width: 100, height: 40 });
  scene.expectLayout("#viewport-units").toMatchBox({ x: 10, y: 350, width: 150, height: 30 });

  scene.expectLayout("#padding-one").toMatchBox({ x: 10, y: 380, width: 120, height: 40 });
  scene.expectLayout("#padding-one-child").toMatchBox({ x: 20, y: 390, width: 20, height: 10 });
  scene.expectLayout("#padding-two").toMatchBox({ x: 10, y: 420, width: 130, height: 30 });
  scene.expectLayout("#padding-two-child").toMatchBox({ x: 25, y: 425, width: 20, height: 10 });
  scene.expectLayout("#padding-three").toMatchBox({ x: 10, y: 450, width: 116, height: 36 });
  scene.expectLayout("#padding-three-child").toMatchBox({ x: 18, y: 454, width: 20, height: 10 });
  scene.expectLayout("#padding-four").toMatchBox({ x: 10, y: 486, width: 106, height: 24 });
  scene.expectLayout("#padding-four-child").toMatchBox({ x: 14, y: 487, width: 20, height: 10 });
  scene.expectLayout("#padding-sides").toMatchBox({ x: 10, y: 510, width: 120, height: 36 });
  scene.expectLayout("#padding-sides-child").toMatchBox({ x: 22, y: 516, width: 20, height: 10 });
  scene.expectLayout("#padding-percent").toMatchBox({ x: 10, y: 546, width: 128, height: 76 });
  scene.expectLayout("#padding-percent-child").toMatchBox({ x: 24, y: 574, width: 20, height: 10 });

  scene.expectLayout("#margin-one").toMatchBox({ x: 20, y: 632, width: 100, height: 20 });
  scene.expectLayout("#margin-two").toMatchBox({ x: 25, y: 662, width: 100, height: 20 });
  scene.expectLayout("#margin-three").toMatchBox({ x: 18, y: 687, width: 100, height: 20 });
  scene.expectLayout("#margin-four").toMatchBox({ x: 14, y: 719, width: 100, height: 20 });
  scene.expectLayout("#margin-sides").toMatchBox({ x: 22, y: 745, width: 100, height: 20 });
  scene.expectLayout("#margin-percent").toMatchBox({ x: 24, y: 793, width: 100, height: 20 });

  scene.expectLayout("#content-box").toMatchBox({ x: 10, y: 841, width: 130, height: 50 });
  scene.expectLayout("#content-box-child").toMatchBox({ x: 25, y: 856, width: 20, height: 10 });
  scene.expectLayout("#border-box").toMatchBox({ x: 10, y: 891, width: 130, height: 50 });
  scene.expectLayout("#border-box-child").toMatchBox({ x: 25, y: 906, width: 20, height: 10 });

  scene.expectLayout("#minmax-case").toMatchBox({ x: 10, y: 941, width: 220, height: 170 });
  scene.expectLayout("#min-width-box").toMatchBox({ x: 10, y: 941, width: 80, height: 20 });
  scene.expectLayout("#max-width-box").toMatchBox({ x: 10, y: 961, width: 70, height: 20 });
  scene.expectLayout("#min-percent-box").toMatchBox({ x: 10, y: 981, width: 110, height: 20 });
  scene.expectLayout("#max-percent-box").toMatchBox({ x: 10, y: 1001, width: 110, height: 20 });
  scene.expectLayout("#min-wins-box").toMatchBox({ x: 10, y: 1021, width: 160, height: 20 });
  scene.expectLayout("#min-height-box").toMatchBox({ x: 10, y: 1041, width: 50, height: 40 });
  scene.expectLayout("#max-height-box").toMatchBox({ x: 10, y: 1081, width: 50, height: 30 });

  scene.expectLayout("#auto-width-box").toMatchBox({ x: 10, y: 1111, width: 280, height: 20 });
  scene.expectLayout("#auto-height-block").toMatchBox({ x: 10, y: 1131, width: 160, height: 65 });
  scene.expectLayout("#auto-height-a").toMatchBox({ x: 15, y: 1136, width: 30, height: 20 });
  scene.expectLayout("#auto-height-b").toMatchBox({ x: 15, y: 1161, width: 40, height: 30 });
  scene.expectLayout("#auto-text").toMatchBox({ x: 10, y: 1196, width: 108, height: 20 });
  scene.expectLayout("#auto-flex").toMatchBox({ x: 10, y: 1216, width: 170, height: 40 });
  scene.expectLayout("#auto-flex-child").toMatchBox({ x: 15, y: 1221, width: 160, height: 30 });
  scene.expectLayout("#auto-flex-a").toMatchBox({ x: 15, y: 1221, width: 20, height: 30 });
  scene.expectLayout("#auto-flex-b").toMatchBox({ x: 45, y: 1221, width: 20, height: 30 });
  scene.expectLayout("#overflow-parent").toMatchBox({ x: 10, y: 1256, width: 100, height: 30 });
  scene.expectLayout("#overflow-child").toMatchBox({ x: 10, y: 1256, width: 160, height: 20 });
  scene.expectLayout("#nested-outer").toMatchBox({ x: 10, y: 1286, width: 250, height: 70 });
  scene.expectLayout("#nested-inner").toMatchBox({ x: 20, y: 1296, width: 230, height: 40 });
  scene.expectLayout("#nested-leaf").toMatchBox({ x: 30, y: 1306, width: 210, height: 10 });
  scene.expectLayout("#after-nested").toMatchBox({ x: 10, y: 1356, width: 280, height: 20 });

  scene.expectText("#fixed").toHaveLines([{ text: "Fixed" }]);
  scene.expectText("#auto-text").toHaveLines([{ text: "Text" }]);
  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#screen", color: "#101010" },
    { op: "drawRect", selector: "#fixed", color: "#101001" },
    { op: "drawRect", selector: "#padding-percent", color: "#101027" },
    { op: "drawRoundedRect", selector: "#content-box", color: "#10102f", radius: 0 },
    { op: "drawRect", selector: "#min-wins-box", color: "#101038" },
    { op: "drawText", selector: "#auto-text", text: "Text" },
  ]);
  scene.expectHitTest({ x: 15, y: 15 }).toBe("#fixed");
  scene.expectHitTest({ x: 26, y: 575 }).toBe("#padding-percent-child");
  scene.expectHitTest({ x: 21, y: 633 }).toBe("#margin-one");
  scene.expectHitTest({ x: 120, y: 1022 }).toBe("#min-wins-box");
  scene.expectHitTest({ x: 165, y: 1262 }).toBe("#overflow-child");
  scene.expectHitTest({ x: 235, y: 1311 }).toBe("#nested-leaf");
  scene.expectHitTest({ x: 20, y: 1367 }).toBe("#after-nested");
  scene.expectFrame().toMatch({ parity: true });
});

console.log("TS_NATIVE_UI_SCENE_DIMENSIONS_INTEGER_CONTRACT_DONE");
