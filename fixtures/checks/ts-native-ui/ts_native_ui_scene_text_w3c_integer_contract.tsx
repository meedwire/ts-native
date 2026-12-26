import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const textContractHtml =
  "<div id=\"screen\">" +
  "<div id=\"preline\">alpha beta gamma</div>" +
  "<div id=\"uppercase\">alpha beta</div>" +
  "<div id=\"indent\">first second</div>" +
  "<div id=\"metadata\">meta</div>" +
  "</div>";

const textContractCss =
  "#screen { display: block; width: 300px; height: 300px; padding: 10px; box-sizing: border-box; background-color: #ffffff; color: #101010; font-family: serif; font-size: 10px; line-height: 14px; } " +
  "#preline { width: 60px; height: 28px; white-space: pre-line; color: #101001; } " +
  "#uppercase { width: 120px; height: 14px; white-space: nowrap; text-transform: uppercase; letter-spacing: 2px; word-spacing: 4px; color: #101002; } " +
  "#indent { width: 48px; height: 28px; white-space: pre-line; text-indent: 12px; text-align: left; color: #101003; } " +
  "#metadata { width: 120px; height: 14px; direction: rtl; writing-mode: horizontal-tb; text-align: start; color: #101004; }";

describeScene("TextW3cIntegerContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(textContractHtml);
  scene.css(textContractCss);

  scene.expectComputedStyle("#screen").toMatch({
    display: "block",
    width: 300,
    height: 300,
    padding: 10,
    backgroundColor: "#ffffff",
    color: "#101010",
    fontSize: 10,
    lineHeight: 14,
  });

  scene.expectLayout("#screen").toMatchBox({ x: 0, y: 0, width: 300, height: 300 });
  scene.expectLayout("#preline").toMatchBox({ x: 10, y: 10, width: 60, height: 28 });
  scene.expectLayout("#uppercase").toMatchBox({ x: 10, y: 38, width: 120, height: 14 });
  scene.expectLayout("#indent").toMatchBox({ x: 10, y: 52, width: 48, height: 28 });
  scene.expectLayout("#metadata").toMatchBox({ x: 10, y: 80, width: 120, height: 14 });

  scene.expectText("#preline").toHaveLines([
    { text: "alpha beta", x: 10, y: 10, height: 14, runs: [{ text: "alpha beta", color: "#101001" }] },
    { text: "gamma", x: 10, y: 24, height: 14, runs: [{ text: "gamma", color: "#101001" }] },
  ]);
  scene.expectText("#uppercase").toHaveLines([
    { text: "ALPHA BETA", x: 10, y: 38, height: 14, runs: [{ text: "ALPHA BETA", color: "#101002" }] },
  ]);
  scene.expectText("#indent").toHaveLines([
    { text: "first", x: 22, y: 52, height: 14, runs: [{ text: "first", color: "#101003" }] },
    { text: "second", x: 10, y: 66, height: 14, runs: [{ text: "second", color: "#101003" }] },
  ]);
  scene.expectText("#metadata").toHaveLines([
    { text: "meta", x: 10, y: 80, height: 14, runs: [{ text: "meta", color: "#101004" }] },
  ]);

  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#screen", color: "#ffffff" },
    { op: "drawText", selector: "#uppercase", text: "ALPHA BETA", color: "#101002" },
    { op: "drawText", selector: "#metadata", text: "meta", color: "#101004" },
  ]);
});

console.log("TS_NATIVE_UI_SCENE_TEXT_W3C_INTEGER_CONTRACT_DONE");
